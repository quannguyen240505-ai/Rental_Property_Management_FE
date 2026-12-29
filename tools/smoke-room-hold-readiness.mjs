// Fixture-only Chrome smoke. Build the production bundle, then run with Node 22+.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
const profile = await mkdtemp(path.join(tmpdir(), 'approval-readiness-chrome-'));
const chromePath = process.env.CHROME_EXECUTABLE || (process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome');
const browser = path.resolve('dist/rental/browser');
const [hold, property, room, customer, staff, owner, viewing, receiptId] = Array.from({length: 8}, randomUUID);
const ref = 'DC-' + receiptId;
const canonicalRef = 'DC-READY-' + receiptId;
const roleId = { OWNER: owner, STAFF: staff, CUSTOMER: customer };
const vnTime = (hours = 0) => new Date(Date.now()+(hours+7)*3600000).toISOString().slice(0,19);
const receipt = { id:receiptId, receiptCode:ref, receiptReference: ref, propertyId:property, roomId:room,
    holdId:hold, customerId:customer, collectedBy:staff, amount:15, paymentMethod:'CASH',
    status:'OWNER_VERIFIED', createdAt: new Date().toISOString().slice(0,-1) };
let approved = false, approvals = 0, receiptRole = 'OWNER', method = 'CASH';
let readinessCode = 'RECEIPT_NOT_FOUND', badPayload = null, getError = 0, postError = 0, expired = false;
const sampledCalls = [];
const tenant = { id: randomUUID(), userId: customer, fullName: 'QA Tenant' };
const cashHandover = {
    handover: { id: randomUUID(), propertyId: property, staffId: staff, status: 'PENDING',
        totalAmount: 1234567, handedOverAt: vnTime(), reconciledAt: null },
    items: [{ receiptId, propertyId: property, holdId: hold, staffId: staff, amount: 1234567 }],
};
let loseApproval = false, denyCash = false, duplicateProfiles = false;
const currentReceipt = () => ({
  ...receipt, collectedBy: receiptRole === 'OWNER' ? owner : staff, paymentMethod: method,
});
const server = createServer(async(req,res) => {
    const url = new URL(req.url,'http://127.0.0.1');
    const p = url.pathname;
    const respond = (status, body) => { res.writeHead(status, {'content-type':'application/json'}); res.end(JSON.stringify(body)); };
    if(p === '/bootstrap') { res.writeHead(200, {'content-type':'text/html'}); return res.end('<!doctype html><title>Review setup</title>'); }
    if(p.startsWith('/api/')) {
        sampledCalls.push([req.method,p]);
        if (p === '/api/room-holds/' + hold + '/approval-readiness') {
            if (getError) return respond(getError, {});
            const body = {
                holdId: hold, roomId: room, expiresAt: elig().expiresAt,
                eligible: readinessCode === 'ELIGIBLE', reasonCode: readinessCode,
                ...(readinessCode === 'ELIGIBLE' ? { verificationReference: canonicalRef } : {}),
                ...badPayload,
            };
            return respond(200, body);
        }
        if (p === '/api/room-holds/' + hold + '/approve') {
            approvals++;
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (req.method !== 'POST' || payload.verificationReference !== canonicalRef)
                return respond(400, {});
            if (loseApproval) {
                loseApproval = false;
                approved = true;
                readinessCode = 'HOLD_NOT_APPROVABLE';
                return respond(503, {});
            }
            if (postError) {
                const status = postError;
                postError = 0;
                if (status === 409) readinessCode = 'RECEIPT_NOT_USABLE';
                return respond(status, {});
            }
            approved = true;
            return respond(200, { ...elig(), id: hold, status: 'APPROVED', verificationReference: canonicalRef });
        }
        if (p === '/api/room-holds/' + hold + '/deposit-eligibility') return respond(200, elig());
        if (p === '/api/room-holds/' + hold) {
            return respond(200, { ...elig(), id: hold, status: elig().holdStatus, expiresAt: vnTime(expired ? -1 : 3) });
        }
        if (p === '/api/tenant-profiles') {
            await new Promise(resolve => setTimeout(resolve, 350));
            return respond(200, duplicateProfiles ? [tenant, { ...tenant, id: randomUUID() }] : [tenant]);
        }
        if (p === '/api/cash-handovers/available') return respond(denyCash ? 403 : 200, []);
        if (p === '/api/cash-handovers') return respond(denyCash ? 403 : 200, denyCash ? {} : [cashHandover]);
        if (p === '/api/deposit-receipts/' + receiptId + '/history')
            return respond(200, readinessCode === 'CUSTOMER_CONFIRMATION_REQUIRED'
                ? [] : [{ reason: 'CUSTOMER_CONFIRMATION', changedBy: customer, changedAt: vnTime() }]);
        if (p === '/api/deposit-receipts/me') return respond(200, [{ receipt, customerConfirmed: false }]);
        if(p === '/api/deposit-receipts') return respond(200,[currentReceipt()]);
        if(p === '/api/rooms/'+room+'/contract-eligibility') return respond(200,{...elig(),requiresHoldId:true,eligible:approved});
        if(p === '/api/rooms/'+room) return respond(200,fixtureRoom());
        if(p === '/api/rooms') return respond(200,[fixtureRoom()]);
        if(p === '/api/public/rooms') return respond(200,[{...fixtureRoom(),propertyName:'QA House'}]);
        if(p === '/api/properties/'+property) return respond(200, fixtureProperty());
        if(p === '/api/properties') return respond(200,[fixtureProperty()]);
        if(p === '/api/users') return respond(200,Object.entries(roleId).map(([role,id])=>({id,role,fullName:'QA '+role,status:'ACTIVE'})));
        if(p === '/api/users/me') return respond(200,{id:roleId[req.headers.authorization?.replace('Bearer qa-','')]||owner,fullName:'QA account'});
        if(p === '/api/viewings/manage') return respond(200,[{id:viewing,roomId:room,propertyId:property,staffId:staff,customerId:customer,
                  status:'COMPLETED',startAt:vnTime(-2),endAt:vnTime(-1),createdAt:vnTime(-3)}]);
        if(p === '/api/room-holds') return respond(200,[{...elig(),id:hold,viewingId:viewing,status:elig().holdStatus,expiresAt:vnTime(3)}]);
        if(p.includes('unread')) return respond(200,{count:0});
        return respond(200,[]);
    }
    let name = p.slice(1);
    if(!name.includes('.'))name='index.html';
    const file = path.resolve(browser,name);
    if(!file.startsWith(browser + path.sep)) {res.writeHead(404);return res.end();}
    try {
        const bytes=await readFile(file);
        res.writeHead(200,{'content-type':name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html'});
        res.end(bytes);
    } catch { res.writeHead(404); res.end(); }
});
function elig() {return {holdId:hold,propertyId:property,roomId:room,customerId:customer,
    holdStatus: approved?'APPROVED':'PENDING_VERIFICATION', roomStatus: approved?'RESERVED':'RESERVED_PENDING',
    expiresAt:vnTime(3)+'+07:00', eligible:!approved, reason:approved?'INVALID_HOLD_STATUS':null};}
function fixtureRoom(){return {id:room,propertyId:property,code:'QA-101',title:'Phòng QA',status:elig().roomStatus,monthlyRent:100};}
function fixtureProperty(){return {id:property,name:'Khu QA',address:'Địa chỉ QA'};}
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const chrome = spawn(chromePath,
  ['--headless=new','--disable-gpu','--disable-background-networking','--no-first-run','--disable-extensions',
   '--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'about:blank'],
   {windowsHide:true,stdio:['ignore','ignore','pipe']});
try {
    const listening = await new Promise((resolve,reject) => {
        const timeout=setTimeout(()=>reject(new Error('Chrome not started')),12000);
        let accumulated='';
        chrome.stderr.on('data',chunk=>{
            accumulated+=chunk;
            const match=accumulated.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);
            if(match){clearTimeout(timeout);resolve(match[1]);}
        });
        chrome.once('error', (error) => { clearTimeout(timeout); reject(error); });
        chrome.once('exit', () => { clearTimeout(timeout); reject(new Error('Chrome exited before starting')); });
    });
    const [target] = (await (await fetch('http://127.0.0.1:'+listening+'/json/list')).json()).filter(x=>x.type==='page');
    const ws=new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
    let seq=0;
    const pending=new Map();
    ws.onmessage = ({data})=>{
      const m=JSON.parse(data);
      if(m.id && pending.has(m.id)){
        const [resolve,reject]=pending.get(m.id);
        pending.delete(m.id);
        m.error?reject(m.error):resolve(m.result);
      }
    };
    function send(method,params={}) {return new Promise((resolve,reject)=>{pending.set(++seq,[resolve,reject]);ws.send(JSON.stringify({id:seq,method,params}));});}
    async function js(expression) {
      const r=await send('Runtime.evaluate',{expression,returnByValue:true});
      if(r.exceptionDetails)throw Error(r.exceptionDetails.text);
      return r.result.value;
    }
    async function until(expression) {
      for(let i=0;i<250;i++){
        try {if(await js(expression))return;}catch{}
        await new Promise(resolve=>setTimeout(resolve,100));
      }
      console.log(await js('location.pathname + ":" + document.body.innerText.slice(0,500)'));
      throw Error('Browser condition not met: '+expression);
    }
    async function set(role,width,route,marker) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:850,deviceScaleFactor:1,mobile:false});
      await send('Page.navigate',{url:origin+'/bootstrap'});
      await until("location.pathname==='/bootstrap' && document.readyState==='complete'");
      await js('sessionStorage.setItem("accessToken",'+JSON.stringify('qa-'+role)+');sessionStorage.setItem("role",'+JSON.stringify(role)+
         ');sessionStorage.setItem("userId",'+JSON.stringify(roleId[role])+');sessionStorage.setItem("expiresAt",'+JSON.stringify(new Date(Date.now()+60*60000).toISOString())+')');
      await send('Page.navigate',{url:origin+route});
      await until('document.body?.innerText.includes('+JSON.stringify(marker)+') && location.pathname==='+JSON.stringify(route.split('?')[0]));
      const size=await js('({ viewport:innerWidth, document:document.documentElement.scrollWidth })');
      assert.ok(size.document <= size.viewport, role + ' page overflows its viewport');
    }
    await send('Page.enable');
    const receiptPath='/payments/deposit-receipts?holdId='+hold;
    const approveSelector='[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Duyệt giữ phòng"))';
    const reloadSelector='[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Kiểm tra lại điều kiện duyệt"))';
    async function hasText(value) {
        await until('document.body.innerText.includes('+JSON.stringify(value)+')');
    }
    async function assertNoApprove() {
        if(await js('Boolean('+approveSelector+')')) throw Error('Unexpected approval button');
    }
    const reasons = {
      RECEIPT_NOT_FOUND: 'Chưa có phiếu thu tiền cọc',
      HOLD_EXPIRED: 'Lượt giữ phòng đã hết hạn.',
      HOLD_NOT_APPROVABLE: 'Trạng thái lượt giữ hiện tại không cho phép duyệt.',
      ROOM_NOT_RESERVED_PENDING: 'Phòng không còn ở trạng thái chờ xác minh.',
      RECEIPT_NOT_OWNER_VERIFIED: 'Chủ trọ chưa xác minh tiền thực nhận.',
      CUSTOMER_CONFIRMATION_REQUIRED: 'Khách chưa xác nhận giao tiền mặt.',
      CASH_HANDOVER_REQUIRED: 'Nhân viên chưa lập yêu cầu bàn giao tiền mặt.',
      CASH_HANDOVER_NOT_RECONCILED: 'Yêu cầu bàn giao đang chờ chủ trọ đối soát.',
      UNKNOWN_COLLECTOR_ROLE: 'Chưa xác định được vai trò lúc thu tiền.',
      RECEIPT_NOT_USABLE: 'Phiếu thu không hợp lệ, đã hủy hoặc đã được sử dụng.',
      RECEIPT_HOLD_MISMATCH: 'Phiếu thu không khớp với thông tin lượt giữ phòng.',
    };
    const readySelector = 'Boolean(' + approveSelector + ')';
    const refresh = () => js(reloadSelector + '.click()');
    await set('OWNER', 375, receiptPath, ref);
    for (const [code, message] of Object.entries(reasons)) {
      readinessCode = code;
      if (code !== 'RECEIPT_NOT_FOUND') await refresh();
      await hasText(message);
      await assertNoApprove();
    }
    assert.equal(approvals, 0);
    readinessCode = 'ELIGIBLE';
    for (const [role, paymentMethod] of [['OWNER', 'CASH'], ['STAFF', 'CASH'], ['OWNER', 'BANK_TRANSFER']]) {
      receiptRole = role;
      method = paymentMethod;
      await set('OWNER', 1280, receiptPath, ref);
      await hasText('Lượt giữ đủ điều kiện duyệt.');
      await until(readySelector);
    }
    assert.ok(!sampledCalls.some(([, endpoint]) =>
      endpoint.startsWith('/internal/') || endpoint.startsWith('/api/cash-handovers') ||
      endpoint.endsWith('/rental-eligibility')), 'Approval used an unrelated endpoint');
    for (const patch of [{ verificationReference: undefined }, { reasonCode: 'UNKNOWN' }]) {
      badPayload = patch;
      await refresh();
      await hasText('Dữ liệu điều kiện duyệt không hợp lệ');
      await assertNoApprove();
    }
    badPayload = null;
    getError = 503;
    await refresh();
    await hasText('Dịch vụ kiểm tra điều kiện duyệt đang gián đoạn');
    await assertNoApprove();
    getError = 0;
    await refresh();
    await until(readySelector);
    postError = 409;
    await js(approveSelector + '.click()');
    await hasText('Máy chủ chưa chấp nhận duyệt');
    await hasText(reasons.RECEIPT_NOT_USABLE);
    await assertNoApprove();
    readinessCode = 'ELIGIBLE';
    await refresh();
    await until(readySelector);
    await js('const button=' + approveSelector + ';button.click();button.click();');
    await hasText('Đã duyệt giữ phòng.');
    assert.equal(approvals, 2, 'Duplicate click sent another POST');
    const contractLink='[...document.querySelectorAll("a")].find(a=>a.textContent.includes("Tạo hợp đồng thuê"))';
    const link=await js(contractLink+'.getAttribute("href")');
    const query=new URL(link,origin).searchParams;
    if(query.get('roomId')!==room || query.get('holdId')!==hold || query.has('customerId')) throw Error('Wrong linked contract data');
    sampledCalls.length=0;
    await js(contractLink+'.click()');
    await hasText('QA Tenant');
    await until('location.pathname==="/owner/contracts/new" && document.body.innerText.includes("QA-101")');
    await until('document.querySelector("#tenantProfileId").value === '+JSON.stringify(tenant.id));
    if(!sampledCalls.some(([,p])=>p.endsWith('/contract-eligibility')) ||
       !sampledCalls.some(([,p])=>p==='/api/room-holds/'+hold)) throw Error('Missing authoritative UC06 reads');
    expired=true;
    await set('OWNER',375,link,'Lượt giữ phòng đã hết hạn');
    if(await js('document.querySelector("button[type=submit]").disabled')!==true) throw Error('Expired hold can submit');
    expired=false;
    approved=false;
    sampledCalls.length = 0;
    await set('STAFF',375,receiptPath,ref);
    await assertNoApprove();
    assert.ok(!sampledCalls.some(([, endpoint]) => endpoint.endsWith('/approval-readiness')));
    await set('CUSTOMER',375,'/payments/receipts/me','Biên nhận tiền cọc');
    await until('!!document.querySelector(".confirm-action")');
    await js('document.querySelector(".confirm-action").focus();document.activeElement.click()');
    await until('!!document.querySelector("dialog[open]")');
    approved = false;
    method = 'CASH';
    readinessCode = 'ELIGIBLE';
    await set('OWNER', 1280, receiptPath, ref);
    await hasText('Đã xác nhận biên nhận');
    await until(readySelector);
    loseApproval = true;
    const postsBefore = approvals;
    await js(approveSelector + '.click()');
    await hasText('Đã xác nhận từ máy chủ: lượt giữ đã được duyệt.');
    await until('!!(' + contractLink + ')');
    assert.equal(approvals, postsBefore + 1, 'Recovery must not replay approve');
    await set('OWNER', 1280, '/viewings/manage', 'Đã duyệt');
    await until('[...document.querySelectorAll("article a")].some(a=>a.textContent.includes("Xem phiếu thu và hợp đồng"))');
    await set('STAFF', 1280, '/viewings/manage', 'Đã duyệt');
    assert.equal(await js('[...document.querySelectorAll("article a")].some(a=>a.textContent.includes("Xem phiếu thu và hợp đồng"))'), false);
    duplicateProfiles = true;
    await set('OWNER', 1280, link, 'có nhiều hồ sơ người thuê');
    assert.equal(await js('document.querySelector("button[type=submit]").disabled'), true);
    await set('STAFF', 1280, '/payments/cash-handovers', '1.234.567');
    denyCash = true;
    await js('[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Tải lại").click()');
    await hasText('Không thể hoàn tất yêu cầu');
    assert.equal(await js('document.body.innerText.includes("1.234.567")'), false);
    console.log('PASS: 12 readiness codes, malformed responses, 503/409, duplicate clicks, UC06, approval recovery, cash denial and role-specific controls');
    ws.close();
} finally {
    if (chrome.pid && chrome.exitCode === null && chrome.signalCode === null) {
        const exited = once(chrome, 'exit');
        chrome.kill();
        await exited;
    }
    server.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
}
