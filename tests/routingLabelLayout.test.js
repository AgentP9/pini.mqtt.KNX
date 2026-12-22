'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {routeLabelPreferredY,packRouteLabels,routePathThroughLabel}=require('../public/routingLabelLayout');
const html=fs.readFileSync(path.join(__dirname,'../public/routing.html'),'utf8');

test('corridor anchor follows the actual curve near its appropriate endpoint',()=>{
 const left=routeLabelPreferredY(350,200,1120,800,470);
 const right=routeLabelPreferredY(350,200,1120,800,990);
 assert.ok(left>200&&left<300);
 assert.ok(right>700&&right<800);
 assert.ok(Math.abs(routeLabelPreferredY(1120,800,350,200,470)-left)<1e-5);
 assert.equal(routeLabelPreferredY(350,200,350,800,470),500);
});
function verify(result,top,gap){
 let edge=top-gap;
 for(const p of result.placed){
  assert.ok(p.y-p.height/2>=edge+gap-1e-7);
  edge=p.y+p.height/2;
 }
 assert.ok(edge<=result.requiredBottom+1e-7);
}
test('dense Christmas switch mappings and direct labels are packed without overlap',()=>{
 const labels=Array.from({length:12},(_,i)=>({id:'route'+i,height:i%3===0?48:30,preferredY:450+Math.floor(i/2)*15}));
 const result=packRouteLabels(labels,60,880,8);
 verify(result,60,8);
 assert.equal(result.placed.length,12);
 assert.deepEqual(result,packRouteLabels([...labels].reverse(),60,880,8));
});
test('dense labels at the bottom are shifted back without crossing the heading',()=>{
 const result=packRouteLabels(Array.from({length:5},(_,i)=>({id:i,height:40,preferredY:390})),80,400);
 verify(result,80,8);
 assert.equal(result.requiredBottom,400);
});
test('the corridor grows rather than letting buttons overlap when there is no space',()=>{
 const result=packRouteLabels(Array.from({length:20},(_,i)=>({id:i,height:48,preferredY:200})),60,420);
 verify(result,60,8);
 assert.equal(result.requiredBottom,60+20*48+19*8);
});
test('connection always passes through the actual label center, including KNX loops',()=>{
 for(const [x1,y1,x2,y2,x,y] of [[350,200,1120,800,990,700],[350,200,350,400,470,250],[550,200,350,800,470,500]]){
  const d=routePathThroughLabel(x1,y1,x2,y2,x,y);
  assert.ok(d.startsWith('M '+x1+' '+y1+' C '));
  assert.ok(d.includes(', '+x+' '+y+' C '));
  assert.ok(d.endsWith(', '+x2+' '+y2));
 }
});
test('designer uses both corridors, routes through packed centers, and sizes the scroll-wide SVG',()=>{
 assert.match(html,/src="\/routingLabelLayout.js"/);
 assert.match(html,/r\.to\.type==='device'&&!r\.bidirectional\?\$\('connections-knx-logic'\):\$\('connections-logic-mqtt'\)/);
 assert.match(html,/routePathThroughLabel\(x1,y1/);
 assert.match(html,/packRouteLabels\(items\.map/);
 assert.match(html,/svg\.style\.width=actualWidth\+'px'/);
 assert.doesNotMatch(html,/if\(paired&&/);
});
