import { test } from 'node:test';
import assert from 'node:assert/strict';
import { admonFallbackAgendaEntries, canUseAgenda, summarizeAgenda, unionSeconds, agendaInput, agendaPrioritiesInput, groupBookingInput, weekRange } from './recruiter-agenda.ts';
const base={id:'x',user_id:'37c352c0-a8c0-4549-b9f5-5642dcf00325',title:'Llamadas',category:'calls_coach',starts_at:'2026-11-25T09:00:00-06:00',ends_at:'2026-11-25T10:00:00-06:00',status:'done',target_count:5,actual_count:7,connected_count:3,source_key:null,notes:''};
test('planned blocks do not count as hours worked or calls',()=>{const r=summarizeAgenda([{...base,status:'planned'}],'2026-11-25','2026-11-25');assert.equal(r.workedSeconds,0);assert.equal(r.callsCoach,0);assert.equal(r.plannedSeconds,3600);assert.equal(r.covered,0);});
test('Coach and ADMON calls stay separate',()=>{const r=summarizeAgenda([base,{...base,id:'b',category:'calls_admon',actual_count:4,connected_count:1,starts_at:'2026-11-25T10:00:00-06:00',ends_at:'2026-11-25T11:00:00-06:00'}],'2026-11-25','2026-11-25');assert.equal(r.callsCoach,7);assert.equal(r.callsAdmon,4);assert.equal(r.connected,4);assert.equal(r.workedSeconds,7200);});
test('overlapping work is not counted twice',()=>{assert.equal(unionSeconds([[0,3600000],[1800000,5400000]]),5400);});
test('breaks and canceled work do not count as working hours',()=>{assert.equal(summarizeAgenda([{...base,category:'break'},{...base,status:'canceled'}],'2026-11-25','2026-11-25').workedSeconds,0);});
test('two timer segments from the same interview count one interview',()=>{const r=summarizeAgenda([{...base,category:'interview_coach',actual_count:0,source_key:'interview_evaluations:abc:2026-11-25T15:00:00Z'},{...base,id:'b',category:'interview_coach',actual_count:0,source_key:'interview_evaluations:abc:2026-11-25T16:00:00Z',starts_at:'2026-11-25T10:00:00-06:00',ends_at:'2026-11-25T11:00:00-06:00'}],'2026-11-25','2026-11-25');assert.equal(r.interviews,1);assert.equal(r.workedSeconds,7200);});
test('connections cannot exceed calls',()=>assert.equal(agendaInput.safeParse({...base,id:undefined,connected_count:8}).success,false));
test('group capacity defaults requested by user: 10 every 30 minutes',()=>assert.deepEqual(groupBookingInput.parse({max_per_slot:10,duration_minutes:30}),{max_per_slot:10,duration_minutes:30}));
test('capacity allows 5 through 20 and rejects outside',()=>{for(const n of [5,20])assert.equal(groupBookingInput.safeParse({max_per_slot:n,duration_minutes:30}).success,true);for(const n of [4,21])assert.equal(groupBookingInput.safeParse({max_per_slot:n,duration_minutes:30}).success,false);});
test('weekly report uses Monday through Sunday',()=>assert.deepEqual(weekRange('2026-11-27'),{from:'2026-11-23',to:'2026-11-29'}));

test('agenda permits admin and recruitment, rejects other-only roles and inactive accounts',()=>{assert.equal(canUseAgenda(['admin'],true),true);assert.equal(canUseAgenda(['recruitment'],true),true);for(const role of ['manager','trainer','generalista','operations_manager','technical_interviewer'])assert.equal(canUseAgenda([role],true),false);assert.equal(canUseAgenda(['admin'],false),false);});
test('calls from another daily block cannot fulfill an unrelated planned quota',()=>{const r=summarizeAgenda([{...base,status:'planned',target_count:5},{...base,id:'b',starts_at:'2026-11-25T10:00:00-06:00',ends_at:'2026-11-25T11:00:00-06:00'}],'2026-11-25','2026-11-25');assert.equal(r.covered,1);assert.equal(r.priorities,2);});
test('manual activities must use half-hour blocks',()=>{const v={user_id:base.user_id,title:'Llamadas',category:'calls_coach',status:'planned',target_count:0,actual_count:0,connected_count:0,notes:''};assert.equal(agendaInput.safeParse({...v,starts_at:'2030-01-07T09:30:00-06:00',ends_at:'2030-01-07T10:00:00-06:00'}).success,true);assert.equal(agendaInput.safeParse({...v,starts_at:'2030-01-07T09:17:00-06:00',ends_at:'2030-01-07T10:00:00-06:00'}).success,false);});
test('daily notebook has exactly five ordered priority slots A1 through A5',()=>{const v={user_id:base.user_id,agenda_date:'2026-11-27',priorities:[1,2,3,4,5].map(slot=>({slot,title:`Prioridad ${slot}`,done:false}))};assert.equal(agendaPrioritiesInput.safeParse(v).success,true);assert.equal(agendaPrioritiesInput.safeParse({...v,priorities:v.priorities.slice(0,4)}).success,false);assert.equal(agendaPrioritiesInput.safeParse({...v,priorities:v.priorities.map((p,i)=>i===4?{...p,slot:6}:p)}).success,false);});
test('blank priorities cannot be marked covered',()=>{const v={user_id:base.user_id,agenda_date:'2026-11-27',priorities:[1,2,3,4,5].map(slot=>({slot,title:'',done:slot===1}))};assert.equal(agendaPrioritiesInput.safeParse(v).success,false);});
test('weekly coverage uses the five fixed priorities instead of notebook activities',()=>{const priorities=[1,2,3,4,5].map(slot=>({id:String(slot),user_id:base.user_id,agenda_date:'2026-11-27',slot,title:slot<=2?'Llamar leads':'',done:slot===1}));const r=summarizeAgenda([], '2026-11-23','2026-11-29',priorities);assert.equal(r.priorities,2);assert.equal(r.covered,1);assert.equal(r.coverage,50);});
test('completed ADMON screenings without timer appear in agenda, count as worked time, and do not duplicate timed entries',()=>{
  const timed={...base,id:'t1',category:'interview_admon',actual_count:0,source_key:'admon_candidates:cand-1:u1:2026-12-23T15:30',starts_at:'2026-12-23T09:38:00-06:00',ends_at:'2026-12-23T09:45:00-06:00'};
  const fallback=admonFallbackAgendaEntries([
    {id:'cand-1',full_name:'Ya con cronómetro',position:'AGENTE DE VENTAS Y ATENCION AL CLIENTE',screening_by:base.user_id,screening_at:'2026-12-23T15:45:00Z',screening_decision:'Pasa',created_at:'2026-12-23T15:38:00Z'},
    {id:'cand-2',full_name:'Diana Patricia López',position:'AGENTE DE VENTAS Y ATENCION AL CLIENTE',screening_by:base.user_id,screening_at:'2026-12-23T18:01:00Z',screening_decision:'No pasa',created_at:'2026-12-23T17:54:00Z'},
    {id:'cand-3',full_name:'Creada ayer',position:'AGENTE DE VENTAS Y ATENCION AL CLIENTE',screening_by:base.user_id,screening_at:'2026-12-23T19:00:00Z',screening_decision:'Pasa',created_at:'2026-12-22T12:00:00Z'},
  ],[timed]);
  assert.equal(fallback.length,2);
  assert.equal(fallback[0].starts_at,'2026-12-23T17:54:00.000Z');
  assert.equal(fallback[0].ends_at,'2026-12-23T18:01:00.000Z');
  assert.equal(fallback[1].starts_at,'2026-12-23T18:45:00.000Z');
  const r=summarizeAgenda([timed,...fallback],'2026-12-23','2026-12-23');
  assert.equal(r.interviews,3);
  assert.equal(r.byCategory.interview_admon,420+420+900);
});
