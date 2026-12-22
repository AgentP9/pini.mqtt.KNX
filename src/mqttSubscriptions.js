'use strict';

// The graph is the authority for inbound traffic. Publish-only topics do not
// need subscriptions; direct logic inputs remain independent of routes.
function desiredMqttTopics(store, logic) {
  const topics = new Set(logic.mqttTopics());
  for (const route of store.routes) {
    if (!route.enabled) continue;
    const source = route.bidirectional && route.from.type === 'device' ? route.to : route.from;
    if (!['mqtt', 'mqttDevice'].includes(source.type)) continue;
    try {
      const endpoint = store.resolve(source, store.endpoints);
      if (endpoint.topic && endpoint.enabled !== false) topics.add(endpoint.topic);
    } catch (err) {
      console.warn('[ROUTING]', err.message);
    }
  }
  return topics;
}

// Track acknowledged subscriptions for the current broker session only.
// Serialize individual topic operations, including rapid edit/revert sequences.
class MqttSubscriptions {
  constructor() {
    this.desired = new Set();
    this.active = new Set();
    this.pending = new Set();
    this.client = null;
    this.retry = null;
  }

  attach(client) {
    this.detach();
    this.client = client;
    this.sync();
  }

  detach() {
    clearTimeout(this.retry);
    this.retry = null;
    this.client = null;
    this.active.clear();
    this.pending.clear();
  }

  setTopics(topics) {
    this.desired = new Set(topics);
    this.sync();
  }

  sync() {
    if (!this.client) return;
    for (const topic of this.desired) {
      if (!this.active.has(topic)) this.change(topic, true);
    }
    for (const topic of this.active) {
      if (!this.desired.has(topic)) this.change(topic, false);
    }
  }

  change(topic, subscribe) {
    if (this.pending.has(topic)) return;
    const client = this.client;
    this.pending.add(topic);
    const done = (err, granted) => {
      if (client !== this.client) return;
      this.pending.delete(topic);
      if (subscribe && granted?.some(entry => entry.qos >= 128)) err = Error('Subscription rejected by broker');
      if (err) {
        console.error('[MQTT] ' + (subscribe ? 'Subscribe' : 'Unsubscribe') + ' error for ' + topic + ':', err.message);
        if (!this.retry) {
          this.retry = setTimeout(() => { this.retry = null; this.sync(); }, 5000);
          this.retry.unref();
        }
        return;
      }
      if (subscribe) this.active.add(topic);
      else this.active.delete(topic);
      console.log('[MQTT] ' + (subscribe ? 'Subscribed to ' : 'Unsubscribed from ') + topic);
      // The desired set may have changed during the broker round trip.
      if (this.desired.has(topic) !== this.active.has(topic)) this.change(topic, this.desired.has(topic));
    };
    try {
      if (subscribe) client.subscribe(topic, done);
      else client.unsubscribe(topic, done);
    } catch (err) { done(err); }
  }
}

module.exports = { desiredMqttTopics, MqttSubscriptions };
