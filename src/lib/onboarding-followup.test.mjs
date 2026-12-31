import { test, expect, mock, beforeEach } from 'bun:test';
import { ONBOARDING_SYNC_STATES, onboardingFollowupPermissions, correctionAllowed, correctionRetry, correctionKey, resendReady, buildCorrectionEmail, correctionWhatsapp, onboardingLabel } from './onboarding-followup.ts';

const id = '11111111-2222-3333-4444-555555555555';
let file, subject, response, calls, patches, emails, tokens, claims, sendOk, rpcArgs, attempts;
const catalog = {ok:true,httpStatus:200,data:{success:true,ambiente:'SANDBOX',version:1,data:{paises:[{idPais:1,nombre:'El Salvador',simboloMoneda:'$'}],conceptosBono:[],quincenas:[]}}};
const remote = (estado='correccion',ambiente='PROD',ronda=1) => ({ok:true,httpStatus:200,data:{success:true,ambiente,data:{prefichas:[{referencia:`coach:${id}`,estado,ronda,idEmpleado:null,datos:{estado:'rechazado',motivo:'Corrige profesión'},documentos:[{codigo:'identidad',estado:'rechazado',motivo:'Foto borrosa'}]}],noEncontradas:[]}}});
const query = table => {
  let changes = null, filters = [], max = null;
  const q = { select(){return q}, eq(k,v){filters.push([k,v]);return q}, in(k,v){filters.push([k,v]);return q}, is(){return q}, not(){return q}, order(){return q}, limit(n){max=n;return q}, update(v){changes=v;return q}, insert(v){if(table==='onboarding_tokens')tokens.push(v);else if(table==='audit_logs')patches.push(v);return q}, maybeSingle(){return finish(true)}, then(resolve,reject){return finish(false).then(resolve,reject)} };
  async function finish(single){
    let data;
    if(table==='applications')data=single?subject:[subject];
    else if(table==='onboarding_files') {
      if(changes){patches.push(changes);Object.assign(file,changes);}
      data = single ? file : (filters.some(([k,v])=>k==='status'&&!v.includes(file.status))||!file.last_synced_at ? []:[file]);
      if(max)expect(max).toBeLessThanOrEqual(100);
    } else if(table==='onboarding_emails') {
      const key=filters.find(([k])=>k==='dedupe_key')?.[1];const emailId=filters.find(([k])=>k==='id')?.[1];
      const target=key?claims.get(key):[...claims.values()].find(e=>e.id===emailId);
      if(changes&&target)Object.assign(target,changes);
      data=single?target??null:target?[target]:[];
    } else if(table==='onboarding_settings')data={auto_send:false};
    else if(table==='staff_countries')data=[{country_code:'SV'}];
    else if(table==='user_roles')data=[{role:'admin'}];
    else data=null;
    return {data,error:null};
  }
  return q;
};
const db={from:query,rpc:async(name,args)=>{
  expect(name).toBe('claim_onboarding_email');rpcArgs.push(args);
  if(args.p_manual&&!resendReady(file.last_email_requested_at))return {data:null,error:{message:'onboarding_resend_cooldown'}};
  const prior=claims.get(args.p_key);
  if(prior&&!correctionRetry(prior.status,prior.attempts,prior.locked_until))return {data:null,error:null};
  const claim={id:args.p_key,status:'requesting',attempts:(prior?.attempts??0)+1,locked_until:new Date(Date.now()+300000).toISOString()};
  claims.set(args.p_key,claim);file.last_email_requested_at=new Date().toISOString();return {data:claim.id,error:null};
}};
mock.module('@/integrations/supabase/client.server',()=>({supabaseAdmin:db}));
mock.module('./nomi4.server',()=>({callNomi4Multipart: async()=>{throw new Error('No uploads expected')},callNomi4:async(path,body)=>{calls.push({path,body});return path==='reclutamientoCatalogos'?catalog:response;}}));
mock.module('./notify.server',()=>({baseUrl:()=> 'https://example.com',sendEmail:async(message)=>{emails.push(message);return {ok:sendOk,status:sendOk?'accepted':'failed'};}}));
mock.module('./scheduling.server',()=>({randomToken:async()=> 'mock-token',sha256Hex:async()=> 'hash-only'}));
const {syncOnboarding,copyOnboardingLinkForStaff,resendOnboardingForStaff,onboardingStaffDetail}=await import('./onboarding.server.ts');
beforeEach(()=>{
  file={id,scope:'coach',subject_id:id,reference:`coach:${id}`,status:'en_revision',round:0,documents:[{code:'identidad',name:'Identidad'}],submitted_at:'2026-12-31',last_synced_at:'2026-12-31',last_email_requested_at:null,data_status:'recibido',data_reason:'',email:'test@example.com',country:'EL SALVADOR'};
  subject={id,full_name:'TEST PHASE MOCK',email:'test@example.com',phone:'7045',country_code:'SV',country:'EL SALVADOR',archived_at:null,manager_evaluations:[{final_decision:'Approved for Training'}],training_roster:[]};
  response=remote();calls=[];patches=[];emails=[];tokens=[];claims=new Map();sendOk=true;rpcArgs=[];
});
const actor={scope:'coach',subjectId:id,actorId:id,actorIsAdmin:true};
test('only confirmed active states are swept with at most 100 refs and no personal values',async()=>{
  expect(ONBOARDING_SYNC_STATES).toEqual(['pendiente_datos','en_revision','correccion','aprobada']);
  await syncOnboarding(undefined,false);
  expect(calls).toEqual([{path:'reclutamientoEstadoPrefichas',body:{referencias:[`coach:${id}`],incluirDatos:false}}]);
  for(const status of ['pending','ficha_creada','cancelada']){file.status=status;calls=[];await syncOnboarding();expect(calls).toEqual([]);}
});
test('failure and noEncontradas preserve known state and record code only',async()=>{
  response={ok:false,code:'SIN_CONEXION',httpStatus:null};await syncOnboarding();expect(file.status).toBe('en_revision');expect(file.last_error).toBe('SIN_CONEXION');
  response={ok:true,data:{success:true,ambiente:'PROD',data:{prefichas:[],noEncontradas:[file.reference]}}};await syncOnboarding();expect(file.status).toBe('en_revision');expect(file.last_error).toBe('PREFICHA_NO_EXISTE');expect(emails).toHaveLength(0);
});
test('two syncs claim just one correction per round, independently of auto-send being off',async()=>{
  await Promise.all([syncOnboarding(),syncOnboarding()]);expect(emails).toHaveLength(1);expect(claims.get(correctionKey(id,1)).status).toBe('accepted');expect(tokens).toHaveLength(1);
  await syncOnboarding();expect(emails).toHaveLength(1);
  response=remote('correccion','PROD',2);await syncOnboarding();expect(emails).toHaveLength(2);expect(claims.has(correctionKey(id,2))).toBe(true);
});
test('failed correction retries no more than three times per round',async()=>{
  sendOk=false;for(let i=0;i<5;i++)await syncOnboarding();expect(emails).toHaveLength(3);expect(claims.get(correctionKey(id,1)).attempts).toBe(3);
});
test('non-PROD sends only to TEST PHASE, unknown environment never sends',async()=>{
  subject.full_name='Real Person';response=remote('correccion','SANDBOX');await syncOnboarding();expect(emails).toHaveLength(0);
  subject.full_name='TEST PHASE MOCK';await syncOnboarding();expect(emails).toHaveLength(1);
  expect(correctionAllowed(null,'TEST PHASE',true)).toBe(false);expect(correctionAllowed('QA','Real Person',true)).toBe(false);
});
test('archived or dropout subject never receives correction',async()=>{
  subject.archived_at='2026-12-31';await syncOnboarding();expect(emails).toHaveLength(0);
  subject.archived_at=null;subject.training_roster=[{status:'DROP OUT DURING TRAINING'}];await syncOnboarding();expect(emails).toHaveLength(0);
});
test('copy refreshes a stale submitted state after return and never touches email claims or old tokens',async()=>{
  const result=await copyOnboardingLinkForStaff(actor);expect(result.status).toBe('correccion');expect(file.status).toBe('correccion');expect(emails).toHaveLength(0);expect(rpcArgs).toHaveLength(0);expect(tokens[0].token_hash).toBe('hash-only');
  expect(calls.find(c=>c.path==='reclutamientoEstadoPrefichas').body.incluirDatos).toBe(false);
  response=remote('en_revision');await expect(copyOnboardingLinkForStaff(actor)).rejects.toThrow('ya envió');
});
test('manual resend works with valid old tokens, first correction claims canonical round, two minute guard is server-side',async()=>{
  expect((await resendOnboardingForStaff(actor)).ok).toBe(true);expect(rpcArgs[0].p_manual).toBe(true);expect(rpcArgs[0].p_key).toBe(correctionKey(id,1));
  expect((await resendOnboardingForStaff(actor)).detail).toContain('2 minutos');expect(emails).toHaveLength(1);
  file.last_email_requested_at=new Date(Date.now()-120001).toISOString();expect((await resendOnboardingForStaff(actor)).ok).toBe(true);expect(emails).toHaveLength(2);expect(tokens).toHaveLength(2);
  await syncOnboarding();expect(emails).toHaveLength(2);
});
test('country check blocks copying, refresh and details before provider access',async()=>{
  const bad={...actor,actorIsAdmin:false,allowedCountries:['GT']};await expect(copyOnboardingLinkForStaff(bad)).rejects.toThrow('país');await expect(onboardingStaffDetail(bad,true)).rejects.toThrow('acceso');expect(calls).toHaveLength(0);
});
test('role permissions distinguish managers read-only and block trainer/applicant',()=>{
  for(const role of ['admin','recruitment','generalista'])expect(onboardingFollowupPermissions([role]).manage).toBe(true);
  expect(onboardingFollowupPermissions(['manager'])).toEqual({view:true,manage:false,allCountries:true});
  for(const role of ['trainer','applicant','operations_manager','technical_interviewer'])expect(onboardingFollowupPermissions([role]).view).toBe(false);
});
test('two minute boundaries and leases honor three attempts',()=>{
  const now=Date.now();expect(resendReady(new Date(now-119999).toISOString(),now)).toBe(false);expect(resendReady(new Date(now-120000).toISOString(),now)).toBe(true);
  expect(correctionRetry('accepted',0,null)).toBe(false);expect(correctionRetry('failed',3,null)).toBe(false);expect(correctionRetry('requesting',2,new Date(now+1).toISOString(),now)).toBe(false);expect(correctionRetry('requesting',2,new Date(now-1).toISOString(),now)).toBe(true);
});
test('correction lists rejected elements only, escapes reasons, and WhatsApp does not welcome again',()=>{
  const message=buildCorrectionEmail({fullName:'TEST PHASE',url:'https://example.com/ingreso/mock',expiresAt:'2027-01-14',dataStatus:'recibido',dataReason:'must not appear',documents:[{code:'id',name:'Identidad',status:'rechazado',reason:'<script>evil</script>'},{code:'title',name:'Secret title',status:'aprobado',reason:'private'}]});
  expect(message.subject).toBe('Necesitamos una corrección para completar tu ingreso');expect(message.html).toContain('&lt;script&gt;');expect(message.html).not.toContain('<script>');expect(message.html).not.toContain('Secret title');expect(message.html).not.toContain('must not appear');expect(message.html).toContain('Corregir mi información');
  expect(correctionWhatsapp({fullName:'TEST PHASE',url:'mock',expiresAt:'2027-01-14'})).not.toContain('Bienvenido');
  expect(onboardingLabel('ficha_creada')).toBe('Ficha creada');
});

test('manual resend cannot duplicate a correction request still in flight', async()=> {
  const key=correctionKey(id,1);claims.set(key,{id:key,status:'requesting',attempts:1,locked_until:new Date(Date.now()+300000).toISOString()});
  const result=await resendOnboardingForStaff(actor);expect(result.status).toBe('already_sent');expect(emails).toHaveLength(0);expect(rpcArgs).toHaveLength(0);
});
