import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodePlatformSteps, encodePlatformStep, validateSteps } from '../src/views/RemoteEmulator/HarmonySteps.mjs';
test('Harmony steps round-trip through existing platform DTO without Android dispatch', () => {
 const step={type:'tap',value:'10,20'};
 const dto=encodePlatformStep(step,1,2);
 assert.equal(dto.platform,6);assert.equal(dto.caseId,2);assert.deepEqual(dto.elements,[]);
 assert.deepEqual(decodePlatformSteps([dto]),[step]);
 assert.deepEqual(decodePlatformSteps([{...dto,disabled:1}]),[]);
 assert.throws(()=>decodePlatformSteps([{...dto,platform:1}]),/Unsupported/);
 assert.throws(()=>decodePlatformSteps([{...dto,stepType:'click'}]),/Unsupported/);
 assert.throws(()=>decodePlatformSteps([{...dto,conditionType:1}]),/Unsupported/);
});
test('invalid steps fail before starting input or importing a platform case', () => {
 for(const step of [{type:'wait',value:'30001'},{type:'tap',value:'-1,2'},{type:'swipe',value:'1,2'},{type:'key',value:'Home; x'}])assert.throws(()=>validateSteps([step]));
 assert.throws(()=>validateSteps(Array(201).fill({type:'wait',value:'0'})),/200/);
});
