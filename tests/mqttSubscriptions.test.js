'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { MqttSubscriptions, desiredMqttTopics } = require('../src/mqttSubscriptions');

function broker() {
  const calls = [];
  return {
    calls,
    subscribe(topic, done) { calls.push(['subscribe', topic, done]); },
    unsubscribe(topic, done) { calls.push(['unsubscribe', topic, done]); },
    operations() { return calls.map(([method, topic]) => [method, topic]); },
    ack(index) { calls[index][2](null); },
  };
}

test('renaming an active topic subscribes to the new topic and unsubscribes from the old', () => {
  const manager = new MqttSubscriptions(), client = broker();
  manager.setTopics(['old/topic', 'shared/topic']);
  manager.attach(client);
  client.ack(0); client.ack(1);
  manager.setTopics(['new/topic', 'shared/topic']);
  assert.deepEqual(client.operations(), [
    ['subscribe', 'old/topic'], ['subscribe', 'shared/topic'],
    ['subscribe', 'new/topic'], ['unsubscribe', 'old/topic'],
  ]);
  client.ack(2); client.ack(3);
  manager.setTopics(['new/topic', 'shared/topic']);
  assert.equal(client.calls.length, 4);
  manager.detach();
});

test('rapid edit and revert waits for each acknowledgement and converges', () => {
  const manager = new MqttSubscriptions(), client = broker();
  manager.attach(client);
  manager.setTopics(['one']);
  manager.setTopics(['two']);
  manager.setTopics(['one']);
  assert.deepEqual(client.operations(), [['subscribe', 'one'], ['subscribe', 'two']]);
  client.ack(1);
  assert.deepEqual(client.operations().at(-1), ['unsubscribe', 'two']);
  client.ack(0); client.ack(2);
  assert.deepEqual([...manager.active], ['one']);
  manager.detach();
});

test('changes while disconnected are applied on reconnect, not to the old client', () => {
  const manager = new MqttSubscriptions(), old = broker(), fresh = broker();
  manager.setTopics(['original']);
  manager.attach(old);
  manager.detach();
  manager.setTopics(['revised']);
  manager.attach(fresh);
  old.ack(0);
  assert.deepEqual(fresh.operations(), [['subscribe', 'revised']]);
  fresh.ack(0);
  assert.deepEqual([...manager.active], ['revised']);
  manager.detach();
});

test('only enabled inbound and bidirectional routes plus logic inputs need subscriptions', () => {
  const knx = { type: 'device', id: 'k' };
  const mqtt = id => ({ type: 'mqtt', id });
  const md = {type:'mqttDevice', id:'md', signal:'channel'};
  const route = (from, to, enabled = true, bidirectional = false) => ({from,to,enabled,bidirectional});
  const store = {
    routes: [
      route(mqtt('in'), knx),
      route(knx, mqtt('out')),
      route(knx, mqtt('two-way'), true, true),
      route(mqtt('disabled'), knx, false),
      route(md, knx),
      route(mqtt('shared'), knx),
      route(knx, knx),
    ],
    endpoints: [],
    resolve: ref => ({topic: ref.id}),
  };
  const logic = {mqttTopics: () => ['shared','enable']};
  assert.deepEqual([...desiredMqttTopics(store, logic)].sort(), ['enable','in','md','shared','two-way']);
  store.routes = store.routes.filter(r => r.from.id !== 'shared');
  assert.ok(desiredMqttTopics(store, logic).has('shared'));
});
