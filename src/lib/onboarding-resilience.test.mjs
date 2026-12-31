import { test, expect, mock, beforeEach } from 'bun:test';
import { readOnboardingSummaryBatches, unavailableOnboarding, showInitialOnboarding, canShareOnboarding, onboardingMatchesFilter, onboardingLabel, buildCorrectionEmail } from './onboarding-followup.ts';
import { buildOnboardingEmail } from './onboarding.ts';

let failIngress = false, failCountries = false, batches = [];
const people = Array.from({length:205},(_,i)=>({id:`person-${i}`,full_name:'TEST PHASE MOCK',email:'mock@example.com',phone:'',country:'EL SALVADOR',country_code:'SV',city:'',stage:'hired',screening_decision:'Pasa',operations_decision:'Pasa',technical_decision:'Pasa',polygraph_status:'approved',training_status:'pending',training_comment:'',manager_evaluations:[],interview_evaluations:[],work_references:[],training_roster:[],recruitment_progress:[]}));
const db = {from(table){
  let ids=[];
  const q={select(){return q},eq(){return q},in(key,value){if(table==='onboarding_files'){expect(key).toBe('subject_id');ids=value;batches.push(value);}return q},is(){return q},order(){return q},limit(){return q},maybeSingle(){return finish(true)},then(a,b){return finish(false).then(a,b)}};
  async function finish(single){
    if(table==='staff_countries' && failCountries)return {data:null,error:{message:'simulated'}};
    if(table==='onboarding_files' && failIngress)return {data:null,error:{message:'simulated'}};
    const data = table==='user_roles' ? [{role:'admin'}] : table==='staff_profiles' ? (single?{active:true,email:'staff@example.com'}:[]) : table==='staff_countries' ? [{country_code:'SV'}] : table==='applications'||table==='admon_candidates' ? people : table==='onboarding_files' ? ids.filter((_,i)=>i%2===0).map(id=>({id:`file-${id}`,subject_id:id,status:'pendiente_datos',round:0,documents:[],data_status:'pendiente',data_reason:'',last_synced_at:null,last_error:null,last_email_requested_at:null})) : [];
    return {data,error:null};
  }
  return q;
}};
mock.module('@tanstack/react-start',()=>({createServerFn:()=>({middleware(){return this},inputValidator(){return this},handler(run){return {run}}})}));
mock.module('@/integrations/supabase/auth-middleware',()=>({requireSupabaseAuth:'required'}));
mock.module('@/integrations/supabase/client.server',()=>({supabaseAdmin:db}));
mock.module('./admon.functions',()=>({requireAdmonStaff:async()=>({db,canEditPolygraph:true,access:{}})}));
mock.module('./nomi4.server',()=>({callNomi4:async()=>{throw new Error('No Nomi4 calls allowed')},callNomi4Multipart:async()=>{throw new Error('No uploads allowed')}}));
mock.module('./notify.server',()=>({sendEmail:async()=>{throw new Error('No emails allowed')},baseUrl:()=> 'https://example.com'}));
mock.module('./scheduling.server',()=>({randomToken:async()=>{throw new Error('No tokens allowed')},sha256Hex:async()=>{throw new Error('No tokens allowed')}}));
const {listTrainingRoster}=await import('./training.functions.ts');
const {listAdmonTraining}=await import('./admon-training.functions.ts');
const context={userId:'actor',supabase:db};
beforeEach(()=>{failIngress=false;failCountries=false;batches=[]});

test('both Training lists query over 100 people in bounded groups and merge states',async()=>{
  const coaches=await listTrainingRoster.run({context});
  expect(coaches.rows).toHaveLength(205);expect(batches.map(b=>b.length)).toEqual([100,100,5]);
  expect(coaches.rows.find(r=>r.id==='person-200').onboarding.status).toBe('pendiente_datos');
  expect(coaches.rows.find(r=>r.id==='person-201').onboarding).toBeNull();
  batches=[];
  const admon=await listAdmonTraining.run({context});
  expect(admon.candidates).toHaveLength(205);expect(batches.map(b=>b.length)).toEqual([100,100,5]);expect(admon.onboarding['person-200'].status).toBe('pendiente_datos');
});
test('Training Coaches and ADMON still load when ingress reads fail',async()=>{
  failIngress=true;
  const coaches=await listTrainingRoster.run({context});const admon=await listAdmonTraining.run({context});
  expect(coaches.rows).toHaveLength(205);expect(admon.candidates).toHaveLength(205);
  for(const row of coaches.rows)expect(row.onboarding.status).toBe('unavailable');
  for(const person of people)expect(admon.onboarding[person.id].status).toBe('unavailable');
});
test('failed ADMON country lookup preserves Training without reading or revealing ingress',async()=>{
  failCountries=true;const result=await listAdmonTraining.run({context});expect(result.candidates).toHaveLength(205);expect(batches).toEqual([]);
  for(const person of people){expect(result.onboarding[person.id]).toEqual(unavailableOnboarding());expect(result.onboardingVisibleIds).toContain(person.id);}
});
test('a thrown batch error affects only its group and never pretends no link was sent',async()=>{
  const result=await readOnboardingSummaryBatches(people.map(p=>p.id),async ids=>{if(ids[0]==='person-100')throw new Error('simulated');return {[ids[0]]:{...unavailableOnboarding(),status:'en_revision'}}});
  expect(result['person-0'].status).toBe('en_revision');expect(result['person-100'].status).toBe('unavailable');expect(result['person-199'].status).toBe('unavailable');expect(result['person-200'].status).toBe('en_revision');
  expect(showInitialOnboarding(result['person-100'])).toBe(false);expect(canShareOnboarding(result['person-100'])).toBe(false);expect(onboardingLabel(result['person-100'].status)).toBe('No disponible');expect(onboardingMatchesFilter(result['person-100'],'pending')).toBe(false);expect(onboardingMatchesFilter(null,'pending')).toBe(true);
});
test('correction box lists only rejected elements and reasons, without welcome steps or empty tables',()=>{
  const result=buildCorrectionEmail({fullName:'TEST PHASE',url:'https://example.com/ingreso/mock',expiresAt:'2027-01-14',dataStatus:'rechazado',dataReason:'Profesión incorrecta',documents:[{code:'id',name:'Identidad',status:'rechazado',reason:'Foto borrosa'},{code:'titulo',name:'Título aprobado',status:'aprobado',reason:'No mostrar'}]});
  const box=result.html.slice(result.html.indexOf('Corrige solo lo indicado'),result.html.indexOf('Puedes subir un PDF'));
  for(const text of ['Datos personales','Profesión incorrecta','Identidad','Foto borrosa'])expect(box).toContain(text);
  for(const text of ['Título aprobado','No mostrar','Llena tus datos','Sube tus documentos','Así de fácil','Ten a la mano','Bienvenido(a)'])expect(result.html).not.toContain(text);
  expect(result.html).not.toMatch(/<table[^>]*>\s*<\/table>/);
  const welcome=buildOnboardingEmail({fullName:'TEST PHASE',url:'https://example.com/ingreso/mock',expiresAt:'2027-01-14',documents:[{code:'id',name:'Identidad'}]});
  for(const text of ['Bienvenido(a)','Así de fácil','Llena tus datos','Sube tus documentos','Ten a la mano','Completar mi ingreso'])expect(welcome.html).toContain(text);
});