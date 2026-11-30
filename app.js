const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const option = (id,label,current) => '<option value="'+esc(id)+'"'+(String(id) === String(current) ? ' selected' : '')+'>'+esc(label)+'</option>';
const clinicOptions = (current,blank='Selecciona una clínica') => option('',blank,current)+CLINICS.map(([id,label]) => option(id,label,current)).join('');
const selectOptions = (values,current,blank) => option('',blank,current)+values.map(value => option(value,value,current)).join('');
const clinicLabel = id => CLINICS.find(c => c[0] === id)?.[1] || 'Todas las clínicas';
const number = n => new Intl.NumberFormat('es-PR').format(n ?? 0);
const monthNow = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Puerto_Rico',year:'numeric',month:'2-digit'}).format(new Date());
const validMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const config = window.PRECISION_CONFIG || {};
const sandboxDemo = location.protocol === 'file:' || new URLSearchParams(location.search).has('demo');
const sb = !sandboxDemo && config.url && config.key ? window.supabase.createClient(config.url,config.key) : null;
const state = {mode:'',profile:null,user:null,tab:'report',offset:0,sheets:[],rows:[],demoRows:new Map(),loadId:0,authId:0,filesId:0,reading:false,saving:false,fileErrors:[]};
function notice(id,message='',success=false) {
 const el = $(id);
 el.textContent = message;
 el.hidden = !message;
 el.classList.toggle('ok',success);
}
async function rpc(name,args) {
 const {data,error} = await sb.rpc('precision_'+name,args);
 if (error) throw new Error(error.message);
 return data;
}
function showAuth(html) {
 if ($('person-dialog').open) $('person-dialog').close();
 if ($('move-dialog').open) $('move-dialog').close();
 resetContactSelection(true);
 $('people-list').replaceChildren();
 $('people-search').value='';
 $('people-booking').value='';
 $('workspace').hidden = true;
 $('auth').innerHTML = html;
 $('auth').hidden = false;
}
function drawSession() {
 if (state.mode === 'demo') {
  $('session').innerHTML = '<select id="demo-role" aria-label="Vista de prueba"><option value="admin">Administración</option><option value="clinic">Clínica · Bayamón</option></select>'+(sb ? '<button class="secondary" id="return-login">Salir de prueba</button>' : '');
  $('demo-role').value = state.profile.admin ? 'admin' : 'clinic';
  $('demo-role').onchange = event => startDemo(event.target.value === 'admin');
  if (sb) $('return-login').onclick = () => { state.mode=''; state.profile=null; loginScreen(); };
  return;
 }
 $('session').innerHTML = state.user ? '<span>'+esc(state.user.email)+'</span><button class="secondary" id="logout">Salir</button>' : '';
 if ($('logout')) $('logout').onclick = async () => {
  const {error} = await sb.auth.signOut();
  if (error) window.alert(error.message);
 };
}
function loginScreen(register=false) {
 drawSession();
 showAuth('<p class="eyebrow">PRECISION HEALTH CENTERS</p><h1>'+(register?'Crear perfil':'Entrar al panel')+'</h1>'+
  '<p class="subtle">Piloto con datos ficticios.</p><form id="login-form"><label>Correo electrónico<input name="email" type="email" autocomplete="email" required></label>'+
  '<label>Contraseña<input name="password" type="password" autocomplete="'+(register?'new-password':'current-password')+'" minlength="8" required></label>'+
  (register?'<label>Clínica<select name="clinic" required>'+clinicOptions('')+'</select></label>':'')+
  '<button class="primary">'+(register?'Crear perfil':'Entrar')+'</button></form><p id="auth-notice" class="feedback" role="status" hidden></p>'+
  '<button id="toggle-register" class="text">'+(register?'Ya tengo cuenta':'Crear perfil')+'</button><button id="try-demo" class="text">Probar sin cuenta</button>');
 $('toggle-register').onclick = () => loginScreen(!register);
 $('try-demo').onclick = () => startDemo(true);
 $('login-form').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const fields = new FormData(form);
  const submit = form.querySelector('button');
  const email = fields.get('email').trim();
  const password = fields.get('password');
  submit.disabled = true;
  try {
   const result = register
    ? await sb.auth.signUp({email,password,options:{data:{requested_clinic:fields.get('clinic')},...(location.protocol === 'https:' ? {emailRedirectTo:location.origin+location.pathname} : {})}})
    : await sb.auth.signInWithPassword({email,password});
   if (result.error) throw result.error;
   if (register && !result.data.session) notice('auth-notice','Revisa tu correo para confirmar tu cuenta.',true);
  } catch (error) {
   if ($('auth-notice')) notice('auth-notice',error.message);
  } finally { submit.disabled = false; }
 };
}
async function applySession(session) {
 const id = ++state.authId;
 if (state.mode === 'demo') return;
 state.user = session?.user || null;
 if (!state.user) {state.mode='';state.profile=null;loginScreen();return;}
 state.mode='remote';
 drawSession();
 showAuth('<p role="status">Verificando acceso…</p>');
 try {
  let profile = await rpc('me');
  if (id !== state.authId) return;
  if (!profile) throw new Error('Confirma tu correo para entrar.');
  const requested = state.user.user_metadata?.requested_clinic;
  if (!profile.admin && !profile.clinic_id && CLINICS.some(c => c[0] === requested)) {
   await rpc('request',{clinic:requested});
   profile = await rpc('me');
   if (id !== state.authId) return;
  }
  state.profile = profile;
  if (profile.admin || profile.approved) { showWorkspace(); return; }
  showAuth('<h1>'+(profile.clinic_id?'Acceso pendiente':'Selecciona tu clínica')+'</h1>'+
   '<p class="subtle">Un administrador de Precision aprobará tu asignación.</p><form id="profile-form"><label>Clínica<select name="clinic" required>'+
   clinicOptions(profile.clinic_id)+'</select></label><button class="primary">Solicitar acceso</button></form><button id="refresh-profile" class="text">Verificar acceso</button><p class="feedback" role="status" id="auth-notice" hidden></p>');
  $('refresh-profile').onclick = () => applySession(session);
  $('profile-form').onsubmit = async event => {
   event.preventDefault();
   const form = event.currentTarget;
   const submit = form.querySelector('button');
   submit.disabled = true;
   try { await rpc('request',{clinic:new FormData(form).get('clinic')}); notice('auth-notice','Solicitud guardada.',true); }
   catch (error) {notice('auth-notice',error.message);}
   finally {submit.disabled=false;}
  };
 } catch (error) {
  if (id !== state.authId) return;
  showAuth('<h1>Acceso al panel</h1><p class="feedback">'+esc(error.message)+'</p><button id="retry-profile" class="secondary">Reintentar</button>');
  $('retry-profile').onclick = () => applySession(session);
 }
}
function startDemo(admin) {
 state.authId++;
 state.mode='demo';
 state.profile={admin,approved:true,clinic_id:admin?null:'bayamon'};
 showWorkspace();
}
function showWorkspace() {
 drawSession();
 $('auth').hidden=true; $('workspace').hidden=false;
 $('demo-banner').hidden=false;
 $('scope').textContent=state.profile.admin?'Administración · todas las clínicas':clinicLabel(state.profile.clinic_id);
 $('clinic-filter').hidden=!state.profile.admin;
 $('service-filter').hidden=!state.profile.admin;
 $('nav').querySelector('[data-tab="detail"]').hidden=!state.profile.admin;
 $('nav').querySelector('[data-tab="access"]').hidden=!state.profile.admin || state.mode==='demo';
 $('clinic').innerHTML=clinicOptions('','Todas las clínicas');
 $('category').innerHTML=selectOptions(SERVICES,'','Todos los servicios');
 if (!validMonth($('period').value)) $('period').value=monthNow();
 changeTab('report');
}
function changeTab(tab) {
 resetContactSelection(true);
 state.tab=tab; state.offset=0;
 for (const button of $('nav').querySelectorAll('[data-tab]')) {
  button.classList.toggle('active',button.dataset.tab===tab);
  if (button.dataset.tab === tab) button.setAttribute('aria-current','page');
  else button.removeAttribute('aria-current');
 }
 for (const id of ['report','people','detail','access']) $(id).hidden=id!==tab;
 $('period-filter').hidden=tab==='people';
 $('filters').hidden=tab==='access'||(tab==='people'&&!state.profile.admin);
 refresh();
}
function rowsTable(rows,detail=false) {
 if (!rows.length) return '<p class="subtle empty">No hay registros para esta selección.</p>';
 return '<div class="table-wrap"><table><thead><tr><th>Nombre completo</th><th>Punto de contacto</th><th>Cita lograda</th><th>Fecha de cita</th>'+(detail?'<th>Clínica</th><th>Servicio</th>':'')+
  '</tr></thead><tbody>'+rows.map(r => '<tr><td>'+esc(r.full_name)+'</td><td>'+esc(r.source)+'</td><td>'+(r.booked?'<span class="yes" aria-label="Sí">✓</span>':'—')+
  '</td><td>'+esc(r.appointment_date || '—')+'</td>'+(detail?'<td>'+esc(clinicLabel(r.clinic_id))+'</td><td>'+esc(r.service)+'</td>':'')+'</tr>').join('')+'</tbody></table></div>';
}
function bars(rows) {
 const max=Math.max(1,...rows.map(([,n])=>n));
 return '<div class="bar-list">'+rows.map(([name,n])=>'<div class="bar-row"><span>'+esc(name)+'</span><span class="track" aria-hidden="true"><i style="width:'+Math.round(n/max*100)+'%"></i></span><strong>'+number(n)+'</strong></div>').join('')+'</div>';
}
function drawReport(data) {
 const admin=state.profile.admin;
 const rate=data.message ? new Intl.NumberFormat('es-PR',{style:'percent',maximumFractionDigits:1}).format(data.converted/data.message) : '—';
 const metric=(title,value,sub='')=>'<div class="card metric"><span>'+title+'</span><strong>'+value+'</strong>'+(sub?'<small>'+sub+'</small>':'')+'</div>';
 const towns=Object.entries(data.towns || {}).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'es-PR'));
 $('report').innerHTML='<div class="cards">'+metric('Citas logradas',number(data.appointments),'Por fecha de cita')+
  metric('Personas que hicieron contacto',number(data.people),'Por mes de contacto')+
  (admin?metric('Mensajes que lograron cita',rate,number(data.converted)+' de '+number(data.message)+' personas por mensaje'):'')+
  '</div><div class="breakdowns'+(admin?'':' single')+'"><section class="card"><h2>Citas por servicio</h2>'+
  bars(SERVICES.map(s=>[s,data.counts?.[s] || 0]))+'</section>'+
  (admin?'<section class="card towns"><h2>Pueblos con más citas</h2>'+(towns.length?bars(towns):'<p class="subtle empty">Sin citas en el período.</p>')+'</section>':'')+'</div>';
}
function drawDetails(rows) {
 $('detail').innerHTML='<div class="card detail-card"><h2>Detalle de leads</h2>'+rowsTable(rows.slice(0,50),true)+
  ((state.offset || rows.length>50)?'<div class="pages"><button id="prev" class="secondary" '+(state.offset===0?'disabled':'')+'>Anterior</button><span class="subtle">Página '+(state.offset/50+1)+'</span><button id="next" class="secondary" '+(rows.length<=50?'disabled':'')+'>Siguiente</button></div>':'')+'</div>';
 if ($('prev')) $('prev').onclick=()=>{state.offset-=50;refresh();};
 if ($('next')) $('next').onclick=()=>{state.offset+=50;refresh();};
}
function drawAccess(rows) {
 $('access').innerHTML='<div class="card detail-card"><h2>Solicitudes de acceso</h2>'+
  (rows.length?'<div class="table-wrap"><table><thead><tr><th>Correo</th><th>Clínica</th><th>Acción</th></tr></thead><tbody>'+
  rows.map((r,i)=>'<tr><td>'+esc(r.email)+'</td><td>'+esc(clinicLabel(r.clinic_id))+'</td><td><button class="secondary" data-approve="'+i+'">Aprobar</button></td></tr>').join('')+
  '</tbody></table></div>':'<p class="subtle empty">No hay solicitudes pendientes.</p>')+'</div>';
 for (const button of $('access').querySelectorAll('[data-approve]')) button.onclick=async()=>{
  const row=rows[+button.dataset.approve];
  if (!window.confirm('¿Aprobar el acceso de '+row.email+' a '+clinicLabel(row.clinic_id)+'?')) return;
  button.disabled=true;
  try {await rpc('approve',{person:row.id,clinic:row.clinic_id}); await refresh('Acceso aprobado.');}
  catch (error) {notice('report-notice',error.message);button.disabled=false;}
 };
}
async function refresh(success='') {
 const token=++state.loadId;
 const period=$('period').value;
 const tab=state.tab;
 const clinic=state.profile.admin?$('clinic').value:state.profile.clinic_id;
 const category=state.profile.admin?$('category').value:'';
 const content=tab==='people'?$('people-list'):$(tab);
 if (tab!=='people'&&tab!=='access'&&!validMonth(period)) {content.replaceChildren();notice('report-notice','Selecciona un mes válido.');return;}
 content.replaceChildren();
 notice('report-notice',state.mode==='remote'?'Cargando…':'');
 const args={period,clinic:clinic||null,category:category||null};
 try {
  let response;
  if (tab==='people') {
   response=await fetchPeople(args.clinic,args.category);
  } else if (state.mode==='demo') {
   const rows=[...state.demoRows.values()].filter(r=>!peopleState.trash.has(personKey(r.clinic_id,r.person_key))&&(!clinic||r.clinic_id===clinic)&&(!category||r.service===category));
   response=tab==='report'?summarize(rows,period):rows.filter(r=>r.contact_month===period||r.appointment_date?.slice(0,7)===period).sort((a,b)=>a.full_name.localeCompare(b.full_name,'es-PR')).slice(state.offset,state.offset+51);
  } else {
   response=await (tab==='report'?rpc('summary',args):tab==='detail'?rpc('details',{...args,start_at:state.offset}):rpc('pending'));
  }
  if (token!==state.loadId || $('workspace').hidden) return;
  if (tab==='report') drawReport(response);
  if (tab==='people') drawPeople(response);
  if (tab==='detail') drawDetails(response);
  if (tab==='access') drawAccess(response);
  notice('report-notice',success,true);
 } catch (error) { if (token===state.loadId) notice('report-notice',error.message); }
}
const FIELD_LABELS={full_name:'Nombre completo',last_name:'Apellidos separados',source:'Punto de contacto',booked:'Estado de cita',appointment_date:'Fecha de cita',contact_date:'Fecha de contacto',service:'Servicio',person_ref:'ID de persona',record_ref:'ID de lead o cita'};
function drawSheets() {
 $('sheets').innerHTML=state.sheets.map((s,i)=>{
  const headers=s.rows[s.header] || [];
  return '<details class="sheet" data-sheet="'+i+'" '+(Object.values(s.map).filter(j=>j>=0).length<4?'open':'')+'><summary>'+esc(s.name)+'</summary>'+
   '<label class="toggle"><input type="checkbox" data-setting="include" '+(s.include?'checked':'')+'> Incluir esta hoja</label>'+
   '<div class="mapping"><label>Fila de encabezados<input type="number" min="1" max="'+s.rows.length+'" value="'+(s.header+1)+'" data-setting="header"></label>'+
   Object.entries(FIELD_LABELS).map(([key,label])=>'<label>'+label+'<select data-field="'+key+'">'+option(-1,'Sin columna',s.map[key])+
    Array.from(headers,(header,k)=> option(k,header || 'Columna '+(k+1),s.map[key])).join('')+'</select></label>').join('')+
   '<label>Servicio para valores sin reconocer<select data-setting="service">'+selectOptions(SERVICES,s.service,'Selecciona…')+'</select></label>'+
   '<label>Punto de contacto si falta<input data-setting="source" maxlength="200" value="'+esc(s.source)+'"></label>'+
   '<label>Tipo de canal (toda la hoja)<select data-setting="channel">'+selectOptions(CHANNELS,s.channel,'Detectar por fila')+'</select></label>'+
   '<label>Sistema de origen para IDs<input data-setting="system" maxlength="100" value="'+esc(s.system)+'"></label>'+
   '<label>Formato de fechas de texto<select data-setting="dateFormat">'+option('mdy','Mes / día / año',s.dateFormat)+option('dmy','Día / mes / año',s.dateFormat)+'</select></label>'+
   '<label>Celdas vacías de estado<select data-setting="emptyBooking">'+option('review','Revisar',s.emptyBooking)+option('no','Sin cita',s.emptyBooking)+'</select></label></div></details>';
 }).join('');
}
function readWorkbook(bytes,name) {
 if (!/\.csv$/i.test(name)) return XLSX.read(bytes,{type:'array',raw:true});
 const raw=new Uint8Array(bytes);
 let csv;
 if (raw[0]===0xff && raw[1]===0xfe) csv=new TextDecoder('utf-16le').decode(raw);
 else if (raw[0]===0xfe && raw[1]===0xff) csv=new TextDecoder('utf-16be').decode(raw);
 else {
  try {csv=new TextDecoder('utf-8',{fatal:true}).decode(raw);}
  catch {csv=new TextDecoder('windows-1252').decode(raw);}
 }
 return XLSX.read(csv,{type:'string',raw:true});
}
async function readFiles(files) {
 const token=++state.filesId;
 state.sheets=[]; state.fileErrors=[];state.reading=true;drawSheets();drawPreview();
 const parsed=[], errors=[];
 for (const file of files) {
  if (!/\.(xlsx|xls|csv)$/i.test(file.name) || file.size>10*1024*1024) { errors.push(file.name+' · archivo no válido o mayor de 10 MB.'); continue; }
  try {
   const book=readWorkbook(await file.arrayBuffer(),file.name);
   for (const name of book.SheetNames) {
    const ws=book.Sheets[name];
    if (!ws['!ref']) continue;
    const range=XLSX.utils.decode_range(ws['!ref']);
    if (range.e.r>10000 || range.e.c-range.s.c>255) throw new Error('La hoja excede el límite de 10,000 filas o 256 columnas.');
    const rows=XLSX.utils.sheet_to_json(ws,{header:1,defval:'',raw:true,blankrows:true,range:{...range,s:{r:0,c:range.s.c}}});
    if (rows.filter(r=>r.some(v=>String(v ?? '').trim())).length<2) continue;
    const header=headerRow(rows);
    parsed.push({name:file.name+' · '+name,rows,header,map:mapHeaders(rows[header]),include:true,source:'',service:'',channel:'',system:'',dateFormat:'mdy',emptyBooking:'review',date1904:!!book.Workbook?.WBProps?.date1904});
   }
  } catch(error) {errors.push(file.name+' · '+(error.message.includes('excede')?error.message:'No se pudo leer el archivo.'));}
 }
 if (token!==state.filesId) return;
 if (!parsed.length && !errors.length) errors.push('Los archivos seleccionados no contienen filas para importar.');
 state.reading=false; state.sheets=parsed;state.fileErrors=errors;drawSheets();drawPreview();
}
function drawPreview() {
 const month=$('upload-period').value;
 const ready=validMonth(month)&&!!$('upload-clinic').value;
 const entries=ready?state.sheets.flatMap(sheet=>importRows(sheet,month)):[];
 const problems=entries.filter(e=>e.errors.length);
 const unique=new Map();
 const conflictKeys=new Set();
 for (const {row,errors} of entries) {
  if (errors.length) continue;
  const prior=unique.get(row.record_key);
  if (prior && JSON.stringify(prior)!==JSON.stringify(row)) conflictKeys.add(row.record_key);
  unique.set(row.record_key,row);
 }
 const duplicates=entries.length-problems.length-unique.size;
 const issues=[];
 if (state.fileErrors.length) issues.push(...state.fileErrors);
 if (!ready) issues.push('Selecciona el mes y la clínica.');
 if (state.reading) issues.push('Leyendo archivos…');
 if (entries.length>10000) issues.push('El máximo es de 10,000 filas por importación.');
 if (conflictKeys.size) issues.push(number(conflictKeys.size)+' identificadores repetidos con datos distintos. Revisa el Excel o asigna un sistema de origen por hoja.');
 if (problems.length) issues.push(number(problems.length)+(problems.length===1?' fila requiere revisión.':' filas requieren revisión.')+' Ajusta las columnas o corrige el Excel.');
 if (!entries.length && state.sheets.length && ready) issues.push('No hay filas en las hojas incluidas.');
 if (issues.length) notice('upload-notice',issues.join(' '));
 else if (entries.length) notice('upload-notice',number(unique.size)+(unique.size===1?' registro listo':' registros listos')+(duplicates?' · '+number(duplicates)+' duplicados idénticos omitidos':'')+'.',true);
 else notice('upload-notice','');
 state.rows=[...unique.values()];
 $('save-upload').disabled=state.saving||!entries.length||!!issues.length;
 const issueList=problems.slice(0,8).map(e=>'<li>'+esc(e.file)+' · fila '+e.line+' · '+esc(e.errors.join(', '))+'</li>').join('');
 $('preview').innerHTML=(issueList?'<ul class="subtle">'+issueList+'</ul>':'')+(state.rows.length?'<h3>Vista previa · '+Math.min(12,state.rows.length)+' de '+number(state.rows.length)+'</h3>'+rowsTable(state.rows.slice(0,12)):'');
}
$('sheets').addEventListener('change',event=>{
 const target=event.target;
 const detail=target.closest('[data-sheet]');
 if (!detail) return;
 const sheet=state.sheets[Number(detail.dataset.sheet)];
 const setting=target.dataset.setting;
 if (target.dataset.field) sheet.map[target.dataset.field]=Number(target.value);
 else if (setting==='header') {
  sheet.header=Math.min(sheet.rows.length-1,Math.max(0,Number(target.value||1)-1));
  sheet.map=mapHeaders(sheet.rows[sheet.header] || []);
  const open=[...$('sheets').querySelectorAll('details')].map((el,i)=>el.open?i:-1);
  drawSheets();
  for (const [i,el] of [...$('sheets').querySelectorAll('details')].entries()) el.open=open.includes(i);
 } else if (setting) sheet[setting]=target.type==='checkbox'?target.checked:target.value.trim();
 drawPreview();
});
function openUpload() {
 state.sheets=[];state.fileErrors=[];state.reading=false;
 $('files').value='';
 $('upload-period').value=$('period').value;
 $('upload-clinic').innerHTML=clinicOptions(state.profile.admin?$('clinic').value:state.profile.clinic_id);
 $('upload-clinic').disabled=!state.profile.admin;
 drawSheets();drawPreview();
 $('upload-dialog').showModal();
}
$('open-upload').onclick=openUpload;
for (const id of ['close-upload','cancel-upload']) $(id).onclick=()=>$('upload-dialog').close();
$('upload-dialog').addEventListener('close',()=>{
 state.filesId++; state.sheets=[];state.rows=[];state.fileErrors=[];state.reading=false;
 $('preview').replaceChildren();$('sheets').replaceChildren();$('files').value='';
});
$('upload-dialog').addEventListener('cancel',event=>{if(state.saving)event.preventDefault();});
$('files').onchange=event=>readFiles(event.target.files);
$('drop').ondragover=event=>{event.preventDefault();$('drop').classList.add('over');};
$('drop').ondragleave=()=>$('drop').classList.remove('over');
$('drop').ondrop=event=>{event.preventDefault();$('drop').classList.remove('over');if(!state.saving)readFiles(event.dataTransfer.files);};
for (const id of ['upload-period','upload-clinic']) $(id).onchange=drawPreview;
$('save-upload').onclick=async ()=>{
 if ($('save-upload').disabled) return;
 const clinic=$('upload-clinic').value;
 const period=$('upload-period').value;
 const payload=state.rows;
 state.saving=true;
 for(const id of ['save-upload','close-upload','cancel-upload','files']) $(id).disabled=true;
 notice('upload-notice','Guardando…');
 try {
  if (state.mode==='demo') {
   for (const row of payload) state.demoRows.set(JSON.stringify([clinic,row.record_key]),{...row,clinic_id:clinic});
  } else {
   await rpc('import',{clinic,payload});
  }
  $('upload-dialog').close();
  $('period').value=period;
  if (state.profile.admin) {$('clinic').value=clinic;$('category').value='';}
  state.offset=0;
  await refresh(number(payload.length)+(payload.length===1?' registro procesado.':' registros procesados.'));
 } catch(error) {notice('upload-notice',error.message);}
 finally {
  state.saving=false;
  for(const id of ['save-upload','close-upload','cancel-upload','files']) $(id).disabled=false;
 }
};
$('download-example').onclick=()=>{
 const month=$('upload-period').value||monthNow();
 const book=XLSX.utils.book_new();
 const rows=[
  ['ID lead','Nombre completo','Punto de contacto','Cita lograda','Fecha de cita','Fecha de contacto','Servicio'],
  ['demo-01','Persona Ejemplo A','WhatsApp','Sí',month+'-12',month+'-03','Audiología'],
  ['demo-02','Persona Ejemplo B','Teléfono','No','',month+'-06','Terapia Física'],
  ['demo-03','Persona Ejemplo C','Formulario web','Sí',month+'-19',month+'-10','Terapia Vestibular']
 ];
 XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(rows),'Citas');
 XLSX.writeFile(book,'Ejemplo_Precision.xlsx');
};
for(const id of ['period','clinic','category']) $(id).onchange=()=>{resetContactSelection();state.offset=0;refresh();};
for(const button of $('nav').querySelectorAll('[data-tab]')) button.onclick=()=>changeTab(button.dataset.tab);
window.addEventListener('DOMContentLoaded',()=>{
 if (!sb) {startDemo(true);return;}
 loginScreen();
 sb.auth.onAuthStateChange((event,session)=>{
  if (event==='INITIAL_SESSION'||event==='SIGNED_OUT'||(event==='SIGNED_IN'&&state.user?.id!==session?.user.id)) setTimeout(()=>applySession(session),0);
 });
});
