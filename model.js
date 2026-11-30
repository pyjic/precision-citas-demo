const CLINICS = [
['aguadilla-mall','Aguadilla (Aguadilla Mall)','Aguadilla'],['aguadilla-shopping','Aguadilla (Aguadilla Shopping)','Aguadilla'],
['bayamon','Bayamón','Bayamón'],['caguas-pavia','Caguas (Edificio Pavía Plaza)','Caguas'],['caguas-audiologos','Caguas (Caguas Audiólogos Asociados)','Caguas'],
['carolina','Carolina','Carolina'],['cayey','Cayey','Cayey'],['corozal','Corozal','Corozal'],['fajardo','Fajardo','Fajardo'],['guayama','Guayama','Guayama'],
['hatillo','Hatillo','Hatillo'],['humacao','Humacao','Humacao'],['manati','Manatí','Manatí'],['mayaguez-novios','Mayagüez (Centro Novios del Oeste)','Mayagüez'],
['mayaguez-pueblo','Mayagüez (Mayagüez Pueblo)','Mayagüez'],['ponce','Ponce','Ponce'],['rio-grande','Río Grande','Río Grande'],['san-german','San Germán','San Germán'],
['san-juan-domenech','San Juan (Ave. Domenech)','San Juan'],['san-juan-hato-rey','San Juan (Hato Rey Audiólogos Asociados)','San Juan'],['san-sebastian','San Sebastián','San Sebastián']
];
const SERVICES = ['Audiología','Terapia Física','Terapia del Habla y Lenguaje','Quiropráctica','Terapia Vestibular'];
const CHANNELS = ['Mensajes','Llamada','Formulario web','Presencial','Referido','Otro'];
const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const FIELDS = {
 full_name:['Nombre completo','Paciente','Nombre del paciente','Full name','Patient name','Name','Lead name','Nombre y apellido','Nombre','First name'],
 last_name:['Apellido','Apellidos','Last name'],
 source:['Punto de contacto','Origen','Canal','Fuente','Source','Lead source','Contact point','Medio','Plataforma'],
 booked:['Cita lograda','Cita confirmada','Confirmó cita','Logró cita','Estado de cita','Estatus','Estado','Booked','Appointment status','Status','Scheduled','Cita'],
 appointment_date:['Fecha de cita','Fecha cita','Fecha de la cita','Appointment date','Appointment start','Cita programada para'],
 contact_date:['Fecha de contacto','Contact date','Lead date','Created at','Fecha lead','Fecha de creación','Fecha ingreso'],
 service:['Servicio','Especialidad','Service','Department','Tipo de servicio'],
 person_ref:['ID paciente','Patient ID','Contact ID','ID contacto','ID persona'],
 record_ref:['ID lead','Lead ID','Record ID','ID registro','Appointment ID','ID cita']
};
const aliases = Object.fromEntries(Object.entries(FIELDS).map(([id,labels]) => [id,labels.map(normalize)]));
function mapHeaders(headers) {
 return Object.fromEntries(Object.entries(aliases).map(([key,names]) => [key,headers.findIndex(h => names.includes(normalize(h)))]));
}
function headerRow(rows) {
 const scores = rows.slice(0,15).map(row => Object.values(mapHeaders(row)).filter(i => i >= 0).length);
 return Math.max(0,scores.indexOf(Math.max(...scores)));
}
function dateValue(value, date1904 = false, dateFormat = 'mdy') {
 if (!value && value !== 0) return null;
 if (typeof value === 'number') {
  const parsed = XLSX.SSF.parse_date_code(value,{date1904});
  if (!parsed) return null;
  value = [parsed.y,parsed.m,parsed.d].map((n,i) => String(n).padStart(i ? 2 : 4,'0')).join('-');
 }
 const text = String(value).trim();
 let parts = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T].*)?$/);
 let date;
 if (parts) date = parts.slice(1).map(Number);
 else {
  parts = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[ T].*)?$/);
  if (!parts) return null;
  date = dateFormat === 'dmy' ? [+parts[3],+parts[2],+parts[1]] : [+parts[3],+parts[1],+parts[2]];
 }
 const [year,month,day] = date;
 const iso = date.map((n,i) => String(n).padStart(i ? 2 : 4,'0')).join('-');
 const check = new Date(iso + 'T12:00:00Z');
 return year >= 1900 && check.getUTCMonth() === month-1 && check.getUTCDate() === day ? iso : null;
}
function booking(value) {
 if (['✓','✔','✅'].includes(String(value).trim())) return true;
 const key = normalize(value);
 if (['si','yes','true','1','x','confirmada','confirmado','agendada','agendado','programada','programado','scheduled','booked','confirmed','attended','completada','completado','asistio','cita lograda','cita confirmada','cita agendada','cita programada','appointment booked','completed','showed'].includes(key)) return true;
 if (['no','false','0','pendiente','pending','cancelada','cancelado','canceled','cancelled','sin cita','no confirmada','no confirmado','no agendada','no agendado','open','no show','no asistio','not booked','not scheduled','new','nuevo'].includes(key)) return false;
 return null;
}
function serviceValue(value) {
 const key = normalize(value);
 if (/audiolog|hearing/.test(key)) return SERVICES[0];
 if (/terapia fisica|physical therapy|fisioterapia/.test(key)) return SERVICES[1];
 if (/habla|speech|lenguaje/.test(key)) return SERVICES[2];
 if (/quiropr|chiropr/.test(key)) return SERVICES[3];
 if (/vestibul|vestib|balance/.test(key)) return SERVICES[4];
 return '';
}
function channelValue(value) {
 const key = normalize(value);
 if (/mensaj|whatsapp|sms|messenger|instagram|facebook|text message|chat|dm\b/.test(key)) return CHANNELS[0];
 if (/llamad|phone|call|telefono/.test(key)) return CHANNELS[1];
 if (/form|web|website/.test(key)) return CHANNELS[2];
 if (/presencial|walk in/.test(key)) return CHANNELS[3];
 if (/refer|referr/.test(key)) return CHANNELS[4];
 return '';
}
function importRows(sheet, month) {
 if (!sheet.include) return [];
 const map = sheet.map;
 return sheet.rows.flatMap((raw,index) => {
  if (index <= sheet.header || !raw.some(v => String(v ?? '').trim())) return [];
  const cell = key => map[key] >= 0 ? raw[map[key]] : '';
  const full_name = ['full_name','last_name'].map(key => String(cell(key) ?? '').trim()).filter(Boolean).join(' ');
  const source = String(cell('source') ?? '').trim() || sheet.source;
  const channel = sheet.channel || channelValue(source);
  const service = serviceValue(cell('service')) || sheet.service;
  const marked = !String(cell('booked') ?? '').trim() && sheet.emptyBooking === 'no' && map.booked >= 0 ? false : booking(cell('booked'));
  const appointment_date = dateValue(cell('appointment_date'),sheet.date1904,sheet.dateFormat);
  const contact_date = dateValue(cell('contact_date'),sheet.date1904,sheet.dateFormat);
  const contact_month = contact_date?.slice(0,7) || month;
  const person_ref = String(cell('person_ref') ?? '').trim().toLowerCase();
  const record_ref = String(cell('record_ref') ?? '').trim().toLowerCase();
  const person_key = normalize(full_name);
  const row = {full_name,source,channel,service,booked:marked === true,appointment_date:marked === true ? appointment_date : null,contact_month,contact_date,person_key,
   record_key:record_ref ? JSON.stringify(['id',normalize(sheet.system || source),record_ref]) : JSON.stringify(['row',person_ref || person_key,normalize(source),service,contact_date || contact_month,(!person_ref && !contact_date) ? appointment_date || '' : ''])};
  const errors = [];
  if (!person_key) errors.push('nombre');
  if (!source || !channel) errors.push('origen o canal');
  if (!service) errors.push('servicio');
  if (marked === null) errors.push('estado de cita');
  if (marked === true && !appointment_date) errors.push('fecha de cita');
  if (String(cell('contact_date') ?? '').trim() && !contact_date) errors.push('fecha de contacto');
  if (source.length > 200 || full_name.length > 200 || row.record_key.length > 500) errors.push('texto demasiado largo');
  return [{row,errors,line:index+1,file:sheet.name}];
 });
}
function summarize(rows,month) {
 const counts = Object.fromEntries(SERVICES.map(s => [s,0]));
 const towns = {};
 const people = new Set(), message = new Set(), converted = new Set();
 let appointments = 0;
 for (const row of rows) {
  if (row.contact_month === month) {
   people.add(row.person_key);
   if (row.channel === CHANNELS[0]) {
    message.add(row.person_key);
    if (row.booked) converted.add(row.person_key);
   }
  }
  if (row.booked && row.appointment_date?.slice(0,7) === month) {
   appointments++;
   counts[row.service]++;
   const town = CLINICS.find(c => c[0] === row.clinic_id)?.[2];
   if (town) towns[town] = (towns[town] || 0)+1;
  }
 }
 return {appointments,people:people.size,message:message.size,converted:converted.size,counts,towns};
}
