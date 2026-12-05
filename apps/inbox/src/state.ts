// What the watcher does with a video folder on each scan. Pure, so tests can walk
// draft -> ready -> running -> done | failed without processes.
import type {Status} from './brief';

export type Step=
  |{do:'none'}
  |{do:'start'}                                   // brief ready: run the runner, mark running
  |{do:'notify';status:'done'|'failed'}           // someone else (the agent) finished it
  |{do:'lost'};                                   // running, but no runner here and none that finishes on its own

export type ScanCtx={
  prev:Status|null|undefined;  // status at the last scan (persisted)
  now:Status|null;             // status in brief.md now
  child:boolean;               // a runner process of ours is alive for this folder
  detached:boolean;            // the runner hands off (starts an agent and exits); the agent writes done/failed
  rawSettled:boolean;          // every file in raw/ has stopped growing
};

export const onScan=({prev,now,child,detached,rawSettled}:ScanCtx):Step=>{
  if(now==='ready')return child||!rawSettled?{do:'none'}:{do:'start'};
  if((now==='done'||now==='failed')&&prev==='running'&&!child)return {do:'notify',status:now};
  if(now==='running'&&!child&&!detached)return {do:'lost'};
  return {do:'none'};
};

// Status after the runner exits. A detached runner exiting 0 only means the
// hand-off worked: the folder stays running until the agent writes done/failed.
export const afterExit=(code:number|null,detached:boolean):'running'|'done'|'failed'=>
  code!==0?'failed':detached?'running':'done';
