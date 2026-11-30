const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), crypto = require('node:crypto');
const properties = new Map([['ENCRYPTION_KEY','ab'.repeat(32)],['NONCE_COUNTER','0'],['READY','yes'],['GITHUB_TOKEN','test-only']]);
const files = new Map(); let mails=[], active='siamonaprt@gmail.com', failMail=false, failWrite=false, serial=0;
const p={getProperty:k=>properties.get(k)??null,setProperty:(k,v)=>properties.set(k,v),setProperties:o=>Object.entries(o).forEach(([k,v])=>properties.set(k,v)),deleteProperty:k=>properties.delete(k)};
const c={console,Date,Number,JSON,Object,Array,String,Error,Math,
 PropertiesService:{getScriptProperties:()=>p},
 Session:{getEffectiveUser:()=>({getEmail:()=> 'siamonaprt@gmail.com'}),getActiveUser:()=>({getEmail:()=>active})},
 LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
 Utilities:{DigestAlgorithm:{SHA_256:'sha256'},getUuid:()=>crypto.randomUUID(),
 computeDigest:(alg,s)=>[...crypto.createHash(alg).update(s).digest()],computeHmacSha256Signature:(s,key)=>[...crypto.createHmac('sha256',key).update(s).digest()],
 base64EncodeWebSafe:b=>Buffer.from(b).toString('base64url'),base64Encode:s=>Buffer.from(s).toString('base64'),base64Decode:s=>[...Buffer.from(s,'base64')],
 newBlob:(b,type,name)=>({getDataAsString:()=>Buffer.from(b).toString(),data:b,type,name}),formatDate:()=> '2026-12-04|5|20'},
 MailApp:{getRemainingDailyQuota:()=>100,sendEmail:m=>{if(failMail)throw Error('simulated');mails.push(m);}},
 UrlFetchApp:{fetch:(url,opt)=>{
  const path=url.split('/contents/')[1].split('?')[0];let status=200,body;
  if(opt.method==='put'){
   if(failWrite){status=409;body={};}else{
    const data=JSON.parse(opt.payload),old=files.get(path);
    if(old && data.sha!==old.sha){status=409;body={};}else{
     const file={content:data.content,sha:String(++serial)};files.set(path,file);body={content:{sha:file.sha}};
    }
   }
  }else {body=files.get(path);if(!body){status=404;body={};}}
  return {getResponseCode:()=>status,getContentText:()=>JSON.stringify(body)};
 }}
};
vm.createContext(c);
for(const file of ['Sjcl.gs','Code.gs']) vm.runInContext(fs.readFileSync(__dirname+'/../apps-script/'+file,'utf8'),c);
const encrypted=c.seal_([{name:'Sensitive person',email:'private@example.com'}]);
assert(!encrypted.includes('Sensitive'));assert(!encrypted.includes('private@example.com'));
assert.equal(c.unseal_(encrypted)[0].name,'Sensitive person');
const e=JSON.parse(encrypted),dec=crypto.createDecipheriv('aes-256-gcm',Buffer.from('ab'.repeat(32),'hex'),Buffer.from(e.iv,'base64'));
const raw=Buffer.from(e.ciphertext,'base64');dec.setAAD(Buffer.from('shivanshi.ca/rsvp/v1'));dec.setAuthTag(raw.subarray(-16));
assert.match(Buffer.concat([dec.update(raw.subarray(0,-16)),dec.final()]).toString(),/Sensitive person/);
e.ciphertext=Buffer.from(raw.map((v,i)=>i===0?v^1:v)).toString('base64');assert.throws(()=>c.unseal_(JSON.stringify(e)));
assert.notEqual(JSON.parse(c.seal_([])).iv,JSON.parse(c.seal_([])).iv);
const input={name:'Test Guest',email:'guest@example.com',phone:'647-555-1234',attendance:'yes',adults:'2',children:'1',blessing:'All the best!',publishConsent:true,website:''};
assert.equal(c.validate_(input).total,3);
assert.equal(c.validate_({...input,attendance:'no'}).total,0);
for (const bad of [{email:'a@b.com,evil@example.com'},{adults:'-1'},{adults:'1.5'},{adults:'0',children:'0'},{blessing:'x'.repeat(201)},{website:'spam'},{phone:'abc'},{attendance:'unknown'}]) assert.throws(()=>c.validate_({...input,...bad}));
const token=()=>{const payload=(Date.now()-5000)+':'+crypto.randomUUID();return payload+':'+c.sign_(payload);};
input.challenge=token();
files.set('data/registrations.enc.txt',{content:Buffer.from(c.seal_([])).toString('base64'),sha:String(++serial)});
let result=c.submitRsvp(input);assert(result.saved);assert.equal(result.emailStatus,'sent');assert.equal(mails.length,1);
const replay=c.submitRsvp(input);assert.equal(result.reference,replay.reference);assert.equal(c.read_().records.length,1);assert.equal(mails.length,1);
assert.equal(c.read_().records[0].blessingStatus,'pending');
assert(!files.get('data/registrations.enc.txt').content.includes('guest@example.com'));
failWrite=true;assert.throws(()=>c.submitRsvp({...input,challenge:token(),email:'other@example.com'}));assert.equal(mails.length,1);failWrite=false;
failMail=true;result=c.submitRsvp({...input,challenge:token(),email:'other@example.com'});assert(result.saved);assert.equal(result.emailStatus,'uncertain');failMail=false;
c.maintenance_();const count=mails.length;c.maintenance_();assert.equal(mails.length,count);assert.equal(mails.filter(x=>x.to==='prithwirajt@yahoo.com').length,1);
assert(c.csv_([{name:'=HYPERLINK("x")'}]).includes("'=HYPERLINK"));
active='';assert.throws(()=>c.reviewBlessings_());active='siamonaprt@gmail.com';
const state=c.read_();properties.set('APPROVE_IDS',state.records[0].id);c.reviewBlessings_();
const published=JSON.parse(Buffer.from(files.get('rsvp-blessings.json').content,'base64'));assert.equal(published.blessings.length,1);assert.deepEqual(Object.keys(published.blessings[0]),['name','message']);
properties.set('HIDE_IDS',state.records[0].id);c.reviewBlessings_();assert.equal(JSON.parse(Buffer.from(files.get('rsvp-blessings.json').content,'base64')).blessings.length,0);
console.log('PASS: AES-GCM interoperability/tamper detection/nonces; validation; save-before-email; replay deduplication; storage/mail failures; backup deduplication; CSV injection; moderation authorization and public-field allowlist.');
