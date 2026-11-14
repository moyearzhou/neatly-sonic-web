import test from 'node:test';
import assert from 'node:assert/strict';
import { createRemoteLatency, latencyTone, videoPacket } from '../src/views/RemoteEmulator/RemoteLatency.mjs';
import { VideoPresentation } from '../src/views/RemoteEmulator/VideoPresentation.mjs';
test('encoder-output fallback publishes a labelled causal upper bound with shell-clock uncertainty',()=>{
 let now=10000,command;const values=[];
 const m=createRemoteLatency({send:c=>{command=c;return true},changed:v=>values.push(v),now:()=>now,maxClockWidth:200,upperBound:true});
 for(let i=0;i<3;i++){m.tick();now+=100;m.receive({type:'videoClock',id:command.id,sourceTime:now+4990});now+=250;}
 const captured=now+5000-20;
 m.presented(captured);
 assert.ok(values.at(-1)>=20 && values.at(-1)<125);
 const displayed=values.at(-1);m.presented(captured-10);assert.equal(values.at(-1),displayed);
 now+=2000;m.tick();assert.equal(values.at(-1),null);
 m.reset();m.presented(now+5000);assert.equal(values.at(-1),null);
});
test('2ms control RTT cannot conceal 300ms video delay with 5s clock skew', () => {
 let now=10000;const commands=[],values=[];
 const m=createRemoteLatency({send:c=>{commands.push(c);return true;},changed:v=>values.push(v),now:()=>now});
 m.tick();now+=2;
 m.receive({type:'latencyPong',id:commands[0].id});assert.equal(values.filter(v=>v!==null).length,0);
 m.receive({type:'videoClock',id:commands[0].id,sourceTime:15001});assert.equal(values.filter(v=>v!==null).length,0);
 for(let i=0;i<2;i++){now+=250;m.tick();now+=2;m.receive({type:'videoClock',id:commands.at(-1).id,sourceTime:now+4999});}
 now=11000;m.presented(15700);assert.equal(values.at(-1),300);
 m.presented(15600);assert.equal(values.at(-1),300);
 now=13000;m.tick();assert.equal(values.at(-1),null);
 m.reset();m.presented(16000);assert.equal(values.at(-1),null);
});
test('unavailable capture timestamp or unbounded calibration never fabricates video age',()=>{
 let now=1000;let command;const values=[];
 const m=createRemoteLatency({send:c=>{command=c;return true;},changed:v=>values.push(v),now:()=>now});
 m.tick();now+=500;m.receive({type:'videoClock',id:command.id,sourceTime:2000});
 m.presented(1200);assert.equal(values.filter(v=>v!==null).length,0);
 assert.deepEqual([0,80,81,150,151].map(latencyTone),['good','good','fair','fair','poor']);
});
test('MSE maps the displayed frame, not the newest received frame',()=>{
 const values=[];const p=new VideoPresentation((capture,at)=>values.push([capture,at]));
 p.add(10000,16);p.add(10016,17);p.add(10033,16);
 p.frame(0.016,10316);assert.deepEqual(values,[[10016,10316]]);
 p.reset();p.frame(0.033,10400);assert.equal(values.length,1);
});
test('versioned timing envelope preserves capture time and legacy decoding',()=>{
 const bytes=new Uint8Array(15);const view=new DataView(bytes.buffer);
 view.setUint32(0,0x4e565431);view.setFloat64(4,123456.75);bytes.set([1,2,3],12);
 assert.deepEqual([...videoPacket(bytes).bytes],[1,2,3]);assert.equal(videoPacket(bytes).captureTime,123456.75);
 assert.equal(videoPacket(new Uint8Array([1,2,3])).captureTime,undefined);
});

test('asymmetric clock probe is bounded and 200ms uncertainty cannot publish a low number',()=>{
 let now=10000,command;const values=[];
 const m=createRemoteLatency({send:c=>{command=c;return true},changed:v=>values.push(v),now:()=>now});
 for(let i=0;i<3;i++){m.tick();now+=150;m.receive({type:'videoClock',id:command.id,sourceTime:now+4990});now+=250;}
 m.presented(now+4800);assert.equal(values.filter(v=>v!==null).length,0);
 // Three narrow causal intervals, despite asymmetric forward/return delay.
 m.reset();
 for(let i=0;i<3;i++){m.tick();now+=10;m.receive({type:'videoClock',id:command.id,sourceTime:now+4998});now+=250;}
 m.presented(now+4703);assert.ok(Math.abs(values.at(-1)-300)<=6);
});
