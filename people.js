const FOLLOW_UP_STATUSES = {
 nuevo:'Nuevo',en_seguimiento:'En seguimiento',contactado:'Contactado',
 cita_confirmada:'Cita confirmada',cerrado:'Cerrado'
};
const peopleState = {local:new Map(),queryTimer:null,list:null,selected:null,busy:false,polling:false,chosen:new Map(),trash:new Map(),inTrash:false,choosing:false,moving:false};
const personForm = $('person-form');
const personDialog = $('person-dialog');
personForm.elements.status.innerHTML=Object.entries(FOLLOW_UP_STATUSES).map(([id,label])=>option(id,label,'')).join('');
const personKey = (clinic,person) => JSON.stringify([clinic,person]);
function demoPerson(clinic,person) {
 const rows=[...state.demoRows.values()].filter(row=>row.clinic_id===clinic&&row.person_key===person)
  .sort((a,b)=>(b.contact_date||b.contact_month).localeCompare(a.contact_date||a.contact_month));
 return {display_name:rows[0]?.full_name,email:'',phone:'',status:'nuevo',follow_up_on:null,follow_up_method:null,revision:0,notes:[],
  ...peopleState.local.get(personKey(clinic,person)),contacts:rows.slice(0,20)};
}
function contactFilters(clinic,category) {
 const query=$('people-search').value.trim();
 const selection=$('people-booking').value;
 const has_appointment=selection ? selection==='yes' : null;
 return {clinic,category,name_query:query,has_appointment,in_trash:peopleState.inTrash};
}
function fetchPeople(clinic,category,keysOnly=false) {
 const args=contactFilters(clinic,category);
 if (state.mode==='remote') return keysOnly?rpc('contact_selection',args):rpc('contact_page',{...args,start_at:state.offset});
 const {name_query,has_appointment,in_trash}=args;
 const deduped=new Map();
 for (const row of state.demoRows.values()) {
  if ((clinic&&row.clinic_id!==clinic)||(category&&row.service!==category)) continue;
  const key=personKey(row.clinic_id,row.person_key);
  if (peopleState.trash.has(key)!==in_trash) continue;
  const prior=deduped.get(key);
  const latest=!prior||(prior.contact_date||prior.contact_month)<(row.contact_date||row.contact_month)?row:prior;
  deduped.set(key,{...latest,booked:row.booked||!!prior?.booked});
 }
 const rows=[...deduped.values()].map(row=>{
  const saved=peopleState.local.get(personKey(row.clinic_id,row.person_key));
  return {...row,display_name:saved?.display_name||row.full_name,status:saved?.status||'nuevo',revision:saved?.revision??0,...peopleState.trash.get(personKey(row.clinic_id,row.person_key))};
 }).filter(row=>(has_appointment===null||row.booked===has_appointment)&&row.display_name.toLowerCase().includes(name_query.toLowerCase()))
  .sort((a,b)=>a.display_name.localeCompare(b.display_name,'es-PR'));
 return keysOnly?rows.map(contactIdentity):rows.slice(state.offset,state.offset+51);
}
function drawPeople(rows) {
 peopleState.list=JSON.stringify(rows);
 const admin=state.profile.admin;
 const page=rows.slice(0,50);
 const trash=peopleState.inTrash;
 const audit=trash?'<th>Fecha de eliminación</th><th>Eliminado por</th><th>Motivo</th>':'';
 const table=page.length?'<div class="table-wrap"><table><thead><tr><th scope="col"><span class="visually-hidden">Selección</span></th><th>Nombre completo</th>'+
  (admin?'<th>Clínica</th>':'')+'<th>Punto de contacto</th><th>Servicio</th><th>Cita lograda</th><th>Estatus</th>'+audit+'</tr></thead><tbody>'+
  page.map((row,i)=>{
   const checkbox='<input type="checkbox" data-choose="'+i+'" aria-label="Seleccionar '+esc(row.display_name)+'">';
   const name=trash?esc(row.display_name):'<button class="text person-link" data-person="'+i+'">'+esc(row.display_name)+'</button>';
   return '<tr><td>'+checkbox+'</td><td>'+name+'</td>'+
    (admin?'<td>'+esc(clinicLabel(row.clinic_id))+'</td>':'')+'<td>'+esc(row.source)+'</td><td>'+esc(row.service)+'</td><td>'+
    (row.booked?'<span class="yes">Sí</span>':'No')+'</td><td>'+esc(FOLLOW_UP_STATUSES[row.status])+'</td>'+
    (trash?'<td>'+esc(contactTimestamp.format(new Date(row.removed_at)))+'</td><td>'+esc(row.removed_by||'—')+
      '</td><td class="contact-reason">'+esc(row.removal_reason)+'</td>':'')+'</tr>';
  }).join('')+'</tbody></table></div>'
  :'<p class="subtle empty">'+(trash?'No hay contactos eliminados para esta selección.':'No hay contactos para esta selección.')+'</p>';
 $('people-list').innerHTML=table+((state.offset||rows.length>50)?'<div class="pages"><button id="people-prev" class="secondary" '+
  (state.offset===0?'disabled':'')+'>Anterior</button><span class="subtle">Página '+(state.offset/50+1)+
  '</span><button id="people-next" class="secondary" '+(rows.length<=50?'disabled':'')+'>Siguiente</button></div>':'');
 for (const button of $('people-list').querySelectorAll('[data-person]')) button.onclick=()=>openPerson(page[Number(button.dataset.person)]);
 for (const checkbox of $('people-list').querySelectorAll('[data-choose]')) {
  const row=page[Number(checkbox.dataset.choose)];
  checkbox.dataset.key=personKey(row.clinic_id,row.person_key);
  checkbox.onchange=()=>{
   if (checkbox.checked) peopleState.chosen.set(checkbox.dataset.key,contactIdentity(row));
   else peopleState.chosen.delete(checkbox.dataset.key);
   syncContactSelection();
  };
 }
 syncContactSelection();
 if ($('people-prev')) $('people-prev').onclick=()=>{state.offset-=50;refresh();};
 if ($('people-next')) $('people-next').onclick=()=>{state.offset+=50;refresh();};
}
$('people-booking').onchange=()=>{resetContactSelection();state.offset=0;refresh();};
$('people-search').oninput=()=>{
 clearTimeout(peopleState.queryTimer);
 resetContactSelection();
 state.loadId++;
 peopleState.queryTimer=setTimeout(()=>{
  if (state.tab!=='people'||$('workspace').hidden) return;
  state.offset=0;
  refresh();
 },250);
};
function personData(item) {
 return state.mode==='remote'?rpc('person',{clinic:item.clinic_id,person:item.person_key}):demoPerson(item.clinic_id,item.person_key);
}
function drawPerson(data) {
 const selected=peopleState.selected;
 selected.revision=data.revision;
 selected.dirty=false;
 $('person-title').textContent=data.display_name;
 for (const field of ['display_name','email','phone','status','follow_up_on','follow_up_method']) personForm.elements[field].value=data[field]??'';
 personForm.elements.note.value='';
 personForm.hidden=false;
 $('person-history').hidden=false;
 $('save-person').disabled=false;
 const timestamp=new Intl.DateTimeFormat('es-PR',{timeZone:'America/Puerto_Rico',dateStyle:'medium',timeStyle:'short'});
 $('person-notes').innerHTML=data.notes.length?'<ol>'+data.notes.map(note=>'<li><small>'+esc(timestamp.format(new Date(note.created_at)))+
  (note.author?' · '+esc(note.author):'')+'</small><p>'+esc(note.body)+'</p></li>').join('')+'</ol>':'<p class="subtle">Aún no hay notas.</p>';
 $('person-contacts').innerHTML='<div class="table-wrap"><table><thead><tr><th>Fecha de contacto</th><th>Punto de contacto</th><th>Servicio</th><th>Cita registrada</th></tr></thead><tbody>'+
  data.contacts.map(contact=>'<tr><td>'+esc(contact.contact_date||contact.contact_month)+'</td><td>'+esc(contact.source)+'</td><td>'+
   esc(contact.service)+'</td><td>'+esc(contact.appointment_date||'—')+'</td></tr>').join('')+'</tbody></table></div>';
}
async function openPerson(row) {
 const selected={clinic_id:row.clinic_id,person_key:row.person_key,revision:null,dirty:false};
 peopleState.selected=selected;
 personForm.hidden=true;
 personForm.reset();
 $('person-history').hidden=true;
 $('person-title').textContent=row.display_name;
 $('person-clinic').textContent=clinicLabel(row.clinic_id);
 $('save-person').disabled=true;
 notice('person-notice','Cargando…');
 personDialog.showModal();
 try {
  const data=await personData(selected);
  if (peopleState.selected!==selected||!personDialog.open) return;
  drawPerson(data);
  notice('person-notice');
 } catch(error) {
  if (peopleState.selected===selected) notice('person-notice',error.message);
 }
}
personForm.oninput=()=>{if (peopleState.selected) peopleState.selected.dirty=true;};
function closePerson(event) {
 if (peopleState.busy || (peopleState.selected?.dirty && !window.confirm('¿Cerrar la ficha sin guardar los cambios?'))) {
  event.preventDefault();
  return;
 }
 personDialog.close();
}
$('close-person').onclick=closePerson;
$('cancel-person').onclick=closePerson;
personDialog.addEventListener('cancel',closePerson);
personDialog.addEventListener('close',()=>{
 peopleState.selected=null;
 personForm.reset();
 $('person-notes').replaceChildren();
 $('person-contacts').replaceChildren();
});
personForm.onsubmit=async event=>{
 event.preventDefault();
 const selected=peopleState.selected;
 if (peopleState.busy||!selected||selected.revision===null) return;
 const {note,...changes}=Object.fromEntries([...new FormData(personForm)].map(([key,value])=>[key,value.trim()]));
 if (!changes.display_name) {notice('person-notice','Escribe el nombre completo.');return;}
 changes.follow_up_on=changes.follow_up_on||null;
 peopleState.busy=true;
 const fields=[...personForm.elements];
 fields.forEach(field=>field.disabled=true);
 $('save-person').disabled=true;
 try {
  let revision;
  if (state.mode==='remote') {
   revision=await rpc('save_person',{clinic:selected.clinic_id,person:selected.person_key,expected_revision:selected.revision,changes,note});
  } else {
   const current=demoPerson(selected.clinic_id,selected.person_key);
   revision=current.revision+1;
   const notes=note?[{body:note,created_at:new Date().toISOString(),author:'Cuenta de prueba'},...current.notes]:current.notes;
   peopleState.local.set(personKey(selected.clinic_id,selected.person_key),{...changes,revision,notes});
  }
  if (peopleState.selected!==selected) return;
  selected.revision=revision;
  selected.dirty=false;
  personForm.elements.note.value='';
  notice('person-notice','Cambios guardados.',true);
  try {
   const data=await personData(selected);
   if (peopleState.selected===selected) drawPerson(data);
  } catch {
   if (peopleState.selected===selected) notice('person-notice','Cambios guardados. Vuelve a abrir la ficha para ver el historial.',true);
  }
  if (state.tab==='people'&&!$('workspace').hidden) refresh();
 } catch(error) {
  if (peopleState.selected===selected) notice('person-notice',error.message);
 } finally {
  peopleState.busy=false;
  fields.forEach(field=>field.disabled=false);
  if (peopleState.selected===selected) $('save-person').disabled=false;
 }
};
async function syncPeople() {
 if (state.mode!=='remote'||!state.profile?.admin||document.hidden||$('workspace').hidden||
     state.tab!=='people'||peopleState.busy||peopleState.polling) return;
 peopleState.polling=true;
 const selected=peopleState.selected;
 const token=state.loadId;
 try {
  if (selected && personDialog.open && selected.revision!==null) {
   const data=await personData(selected);
   if (peopleState.selected!==selected||peopleState.busy||data.revision===selected.revision) return;
   if (selected.dirty) notice('person-notice','La ficha cambió desde otra sesión. Copia tu borrador y vuelve a abrirla antes de guardar.');
   else drawPerson(data);
  } else if (!selected) {
   if ($('people-list').contains(document.activeElement)) return;
   const rows=await fetchPeople($('clinic').value||null,$('category').value||null);
   if (token===state.loadId&&state.mode==='remote'&&state.profile?.admin&&!$('workspace').hidden&&!peopleState.selected&&!$('people-list').contains(document.activeElement)&&JSON.stringify(rows)!==peopleState.list) drawPeople(rows);
  }
 } catch {
  // Manual actions report connection errors. The next sync retries silently.
 } finally {
  peopleState.polling=false;
 }
}
setInterval(syncPeople,10000);
document.addEventListener('visibilitychange',syncPeople);

const contactTimestamp=new Intl.DateTimeFormat('es-PR',{timeZone:'America/Puerto_Rico',dateStyle:'medium',timeStyle:'short'});
const moveDialog=$('move-dialog');
const moveForm=$('move-form');
let pendingMove=null;
function contactIdentity({clinic_id,person_key}) {
 return {clinic_id,person_key};
}
function syncContactSelection() {
 const count=peopleState.chosen.size;
 $('contact-selection').textContent=count?number(count)+(count===1?' contacto seleccionado':' contactos seleccionados'):'';
 $('clear-contacts').hidden=!count;
 $('move-contacts').disabled=!count||peopleState.choosing||peopleState.moving;
 $('select-contacts').disabled=peopleState.choosing||peopleState.moving||!$('people-list').querySelector('[data-choose]');
 for (const box of $('people-list').querySelectorAll('[data-choose]')) box.checked=peopleState.chosen.has(box.dataset.key);
}
function resetContactSelection(resetTrash=false) {
 peopleState.chosen.clear();
 if (resetTrash) peopleState.inTrash=false;
 const trash=peopleState.inTrash;
 $('contact-trash-toggle').hidden=!state.profile?.admin;
 $('contact-trash-toggle').textContent=trash?'Volver a contactos':'Papelera';
 $('contact-trash-info').hidden=!trash;
 $('move-contacts').textContent=trash?'Restaurar':'Eliminar';
 $('move-contacts').classList.toggle('contact-delete',!trash);
 syncContactSelection();
}
$('clear-contacts').onclick=()=>resetContactSelection();
$('contact-trash-toggle').onclick=()=>{
 if (!state.profile?.admin) return;
 peopleState.inTrash=!peopleState.inTrash;
 resetContactSelection();
 state.offset=0;
 refresh();
};
$('select-contacts').onclick=async()=>{
 const token=state.loadId;
 peopleState.choosing=true;
 syncContactSelection();
 try {
  const clinic=state.profile.admin?$('clinic').value||null:state.profile.clinic_id;
  const category=state.profile.admin?$('category').value||null:null;
  const targets=await fetchPeople(clinic,category,true);
  if (token!==state.loadId||$('workspace').hidden||state.tab!=='people') return;
  peopleState.chosen=new Map(targets.map(item=>[personKey(item.clinic_id,item.person_key),item]));
 } catch(error) {
  if (token===state.loadId) notice('report-notice',error.message);
 } finally {
  peopleState.choosing=false;
  syncContactSelection();
 }
};
$('move-contacts').onclick=()=>{
 if (!peopleState.chosen.size) return;
 const restore=peopleState.inTrash;
 const count=peopleState.chosen.size;
 pendingMove={targets:[...peopleState.chosen.values()],restore};
 moveForm.reset();
 moveForm.elements.reason.required=!restore;
 $('move-reason-label').hidden=restore;
 $('move-title').textContent=restore?'Restaurar contactos':'Eliminar contactos';
 $('move-message').textContent=(restore?'Restaurar ':'Mover a la papelera ')+number(count)+(count===1?' contacto.':' contactos.');
 $('confirm-move').textContent=restore?'Restaurar':'Eliminar';
 notice('move-notice');
 moveDialog.showModal();
};
$('cancel-move').onclick=()=>moveDialog.close();
moveDialog.addEventListener('cancel',event=>{if (peopleState.moving) event.preventDefault();});
moveDialog.addEventListener('close',()=>{pendingMove=null;moveForm.reset();});
moveForm.onsubmit=async event=>{
 event.preventDefault();
 const action=pendingMove;
 if (!action||peopleState.moving) return;
 const {targets,restore}=action;
 const reason=moveForm.elements.reason.value.trim();
 if (!restore&&!reason) {notice('move-notice','Escribe el motivo de eliminación.');return;}
 peopleState.moving=true;
 $('confirm-move').disabled=true;
 $('cancel-move').disabled=true;
 try {
  let affected;
  if (state.mode==='remote') affected=await rpc('move_contacts',{targets,restore,reason:restore?null:reason});
  else {
   for (const item of targets) {
    const key=personKey(item.clinic_id,item.person_key);
    if (restore) peopleState.trash.delete(key);
    else peopleState.trash.set(key,{removed_at:new Date().toISOString(),removed_by:'Cuenta de prueba',removal_reason:reason});
   }
   affected=targets.length;
  }
  if (pendingMove!==action||!moveDialog.open) return;
  moveDialog.close();
  resetContactSelection();
  state.offset=0;
  await refresh(number(affected)+(affected===1?' contacto ':' contactos ')+(restore?(affected===1?'restaurado.':'restaurados.'):(affected===1?'eliminado.':'eliminados.')));
 } catch(error) {
  if (pendingMove===action) notice('move-notice',error.message);
 } finally {
  peopleState.moving=false;
  $('confirm-move').disabled=false;
  $('cancel-move').disabled=false;
  syncContactSelection();
 }
};
