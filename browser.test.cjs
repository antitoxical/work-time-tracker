const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
const BASE=process.env.TRACKER_TEST_URL || 'http://127.0.0.1:8000';
const output=process.env.TRACKER_SCREENSHOTS || '/tmp/work-time-tracker-screenshots';
fs.mkdirSync(output,{recursive:true});
const instant=hour=>new Date(`2026-10-12T${hour}:00Z`);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']});
 let count=0;
 const errors=[];
 async function newPage(context){const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));return p}
 async function state(p){return p.evaluate(async()=> (await import('./storage.js')).getData())}
 try {
  // Actual handlers, fixed time, and a real reload across midnight.
  const context=await browser.newContext({timezoneId:'Europe/Minsk'});
  const p=await newPage(context);
  await p.clock.install({time:instant('06:00')});
  p.on('dialog',d=>d.accept());
  await p.goto(BASE,{waitUntil:'networkidle'});
  await p.clock.setFixedTime(instant('06:00'));
  await p.locator('#startBtn').click();
  await p.waitForFunction(()=>document.getElementById('statusBadge').textContent==='Работаю');
  await p.clock.setFixedTime(instant('09:00'));
  await p.locator('#lunchBtn').click();
  await p.waitForFunction(()=>document.getElementById('statusBadge').textContent==='На обеде');
  await p.clock.setFixedTime(instant('09:30'));
  await p.evaluate(()=>import('./render.js').then(m=>m.tick()));
  assert.equal(await p.locator('#netView').innerText(),'3:00');
  assert.equal(await p.locator('#timer').innerText(),'03:00:00');
  await p.locator('[data-screen="calendar"]').click();
  await p.locator('[data-date="2026-10-12"]').click();
  const worked=p.locator('.cal-detail-cell').filter({has:p.getByText('Отработано',{exact:true})}).locator('.cal-detail-value');
  assert.equal(await worked.innerText(),'3 ч');
  await p.locator('[data-screen="today"]').click();
  await p.locator('#finishBtn').click();
  await p.waitForFunction(()=>document.getElementById('statusBadge').textContent==='День завершён');
  assert.equal(await p.locator('#netView').innerText(),'3:00');
  assert.equal((await state(p))[0].lunch,30);
  count++; console.log('PASS tracked lunch/finish: 180 minutes on timer, cards and persisted record');
  await p.evaluate(async()=>{const s=await import('./storage.js');s.setData([]);s.save()});
  await p.clock.setFixedTime(new Date('2026-10-12T19:00:00Z'));
  await p.locator('#startBtn').click();
  await p.waitForFunction(()=>document.getElementById('statusBadge').textContent==='Работаю');
  await p.clock.setFixedTime(new Date('2026-10-13T03:00:00Z'));
  await p.reload({waitUntil:'networkidle'});
  assert.equal((await state(p))[0].active,true);
  assert.equal(await p.locator('#timer').innerText(),'08:00:00');
  await p.locator('#finishBtn').click();
  await p.waitForFunction(()=>document.getElementById('statusBadge').textContent==='Не работаю');
  assert.equal((await state(p))[0].date,'2026-10-12');
  count++;console.log('PASS night shift persists across reload: 22:00–06:00 = 8 hours');
  await p.locator('[data-screen="history"]').click();
  await p.locator('#mDate').fill('2026-10-13');
  await p.locator('#mStart').fill('22:00');await p.locator('#mEnd').fill('06:00');await p.locator('#mLunch').fill('0');await p.locator('#mNextDay').check();
  await p.locator('#manualForm button[type="submit"]').click();
  await p.waitForFunction(async()=> (await import('./storage.js')).getData().length===2);
  const entries=await state(p);assert.equal((new Date(entries[1].end)-new Date(entries[1].start))/3600000,8);
  count++;console.log('PASS actual manual night-shift form');
  // Another tab gets fresh state and cannot launch an independent active shift.
  const other=await newPage(context);await other.goto(BASE,{waitUntil:'networkidle'});
  await p.evaluate(async()=>{const s=await import('./storage.js');s.setData([]);s.save()});
  await p.locator('[data-screen="today"]').click();await p.locator('#startBtn').click();
  await other.waitForFunction(()=>document.getElementById('statusBadge').textContent==='Работаю');
  assert.equal((await state(other)).filter(e=>e.active).length,1);
  await other.locator('#lunchBtn').click();
  await p.waitForFunction(()=>document.getElementById('statusBadge').textContent==='На обеде');
  count++;console.log('PASS two tabs share the active shift and lunch state');
  await context.close();

  const manualContext=await browser.newContext({timezoneId:'Europe/Minsk'});
  const manual=await newPage(manualContext);
  await manual.clock.install({time:instant('15:00')});
  manual.on('dialog',d=>d.accept());
  await manual.goto(BASE,{waitUntil:'networkidle'});
  await manual.clock.setFixedTime(instant('15:00'));
  await manual.locator('[data-screen="history"]').click();
  await manual.locator('#mDate').fill('2026-10-12');
  await manual.locator('#mStart').fill('09:00');await manual.locator('#mEnd').fill('17:00');await manual.locator('#mLunch').fill('60');
  await manual.locator('#manualForm button[type="submit"]').click();
  await manual.waitForFunction(async()=> (await import('./storage.js')).getData().length===1);
  await manual.locator('[data-screen="today"]').click();
  assert.equal(await manual.locator('#timer').innerText(),'07:00:00');
  await manual.locator('#startBtn').click();
  await manual.waitForFunction(()=>document.getElementById('statusBadge').textContent==='Работаю');
  await manual.clock.setFixedTime(instant('16:00'));
  await manual.locator('#finishBtn').click();
  await manual.waitForFunction(()=>document.getElementById('statusBadge').textContent==='День завершён');
  assert.equal(await manual.locator('#timer').innerText(),'08:00:00');
  assert.equal(await manual.locator('#netView').innerText(),'8:00');
  count++;console.log('PASS manual 09:00–17:00, lunch 60, resumed 18:00–19:00 = 8 hours');
  await manual.locator('[data-screen="calendar"]').click();
  await manual.locator('[data-date="2026-10-20"]').click();
  await manual.locator('#calMarkDay').click();
  await manual.waitForFunction(async()=> (await import('./storage.js')).getData().length===2);
  await manual.locator('.cal-edit-btn').click();
  await manual.locator('.edit-start').fill('09:00');await manual.locator('.edit-end').fill('17:00');
  await manual.locator('#editForm button[type="submit"]').click();
  await manual.waitForFunction(()=>document.getElementById('editModal').classList.contains('hidden'));
  assert.match(await manual.locator('#calDetailContent').innerText(),/8 ч/);
  assert.equal((await state(manual)).find(r=>r.date==='2026-10-20').isZeroDay,false);
  await manual.locator('.cal-del-btn').click();
  await manual.waitForFunction(async()=> (await import('./storage.js')).getData().length===1);
  await manual.locator('[data-screen="history"]').click();
  assert.equal(await manual.locator('#rows tr').count(),1);
  count++;console.log('PASS calendar mark/edit/delete refreshes detail and history');
  await manualContext.close();

  const exportContext=await browser.newContext({timezoneId:'Europe/Minsk'});
  const exportPage=await newPage(exportContext);
  await exportPage.clock.install({time:instant('15:00')});
  await exportPage.addInitScript(()=>{
   const entry=(id,date,start='09:00',end='17:00',lunch=0)=>({id,date,start,end,lunch,active:false});
   localStorage.setItem('workTimeTrackerV3',JSON.stringify([
    entry('november','2026-11-01'),
    entry('october-later','2026-10-20','09:00','15:00',60),
    entry('september','2026-09-30'),
    entry('october-earlier','2026-10-12','09:00','17:00',60),
    entry('last-year','2025-10-12'),
    entry('night','2026-10-31','22:00','06:00'),
    {...entry('active','2026-10-22','09:00',null),active:true},
    {...entry('zero','2026-10-21','09:00','09:00'),isZeroDay:true}
   ]));
  });
  await exportPage.goto(BASE,{waitUntil:'networkidle'});
  const beforeExport=await state(exportPage);
  await exportPage.locator('[data-screen="history"]').click();
  await exportPage.locator('#prevMonth').click();
  await exportPage.locator('#settingsBtn').click();
  assert.equal(await exportPage.locator('#exportMonth').inputValue(),'2026-09');
  async function exportCsv(month) {
   await exportPage.locator('#exportMonth').fill(month);
   const pending=exportPage.waitForEvent('download');
   await exportPage.locator('#exportBtn').click();
   const download=await pending;
   assert.equal(download.suggestedFilename(),`work-time-${month}.csv`);
   const csv=fs.readFileSync(await download.path(),'utf8');
   assert.equal(csv.charCodeAt(0),0xFEFF);
   return csv;
  }
  const september=await exportCsv('2026-09');
  assert.match(september,/"2026-09-30"/);
  assert.doesNotMatch(september,/2026-10|2026-11|2025-10/);
  const october=await exportCsv('2026-10');
  assert.deepEqual(october.split('\n').slice(1,5).map(line=>line.split(';')[0]),['"2026-10-12"','"2026-10-20"','"2026-10-21"','"2026-10-31"']);
  assert.match(october,/"2026-10 — итого";"";"";"";"20:00";""/);
  assert.match(october,/"2026-10 — среднее\/день";"";"";"";"5:00";""/);
  assert.doesNotMatch(october,/2026-09|2026-11|2025-10|2026-10-22/);
  const november=await exportCsv('2026-11');
  assert.match(november,/"2026-11-01"/);
  assert.doesNotMatch(november,/2026-10/);
  const lastYear=await exportCsv('2025-10');
  assert.match(lastYear,/"2025-10-12"/);
  assert.doesNotMatch(lastYear,/2026-/);
  let unexpectedDownloads=0;
  const countDownload=()=>unexpectedDownloads++;
  exportPage.on('download',countDownload);
  await exportPage.locator('#exportMonth').fill('2027-01');
  const emptyDialog=exportPage.waitForEvent('dialog');
  const emptyClick=exportPage.locator('#exportBtn').click();
  const dialog=await emptyDialog;
  assert.match(dialog.message(),/нет завершённых записей/);
  await dialog.accept();
  await emptyClick;
  await exportPage.locator('#exportMonth').fill('');
  await exportPage.locator('#exportBtn').click();
  assert.equal(await exportPage.locator('#exportMonth').evaluate(input=>input.validity.valueMissing),true);
  assert.equal(unexpectedDownloads,0);
  exportPage.off('download',countDownload);
  assert.deepEqual(await state(exportPage),beforeExport);
  const backupPending=exportPage.waitForEvent('download');
  await exportPage.locator('#backupBtn').click();
  const backupDownload=await backupPending;
  assert.equal(JSON.parse(fs.readFileSync(await backupDownload.path(),'utf8')).records.length,8);
  await exportPage.locator('#closeSettings').click();
  await exportPage.locator('#nextMonth').click();
  await exportPage.locator('#settingsBtn').click();
  assert.equal(await exportPage.locator('#exportMonth').inputValue(),'2026-10');
  await exportContext.close();
  count++;console.log('PASS monthly CSV: history default, year/month filter, totals, night/active/zero days, empty selection, full JSON backup and unchanged records');

  for(const width of [390,600,820,1280]) for(const theme of ['light','dark']) {
   const ctx=await browser.newContext({viewport:{width,height:900},timezoneId:'Europe/Minsk',colorScheme:theme});
   const page=await newPage(ctx);
   await page.addInitScript(({theme})=>{
    localStorage.setItem('workTimeTheme',theme);
    const records=Array.from({length:12},(_,i)=>({id:`visual-${i}`,date:`2026-10-${String(i+1).padStart(2,'0')}`,start:'09:00',end:i%2?'17:30':'17:00',lunch:60,active:false}));
    localStorage.setItem('workTimeTrackerV3',JSON.stringify(records));
   },{theme});
   await page.goto(BASE,{waitUntil:'networkidle'});
   assert.equal(await page.locator('#todayScreen').getAttribute('class'),'screen active');
   for(const screen of ['today','calendar','history','stats']) {
    await page.locator(`[data-screen="${screen}"]`).click();await page.waitForTimeout(250);
    const layout=await page.evaluate(()=>({width:innerWidth,body:document.documentElement.scrollWidth,calendar:document.querySelector('.fc-scrollgrid')?.getBoundingClientRect().width,container:document.querySelector('.fc-card').getBoundingClientRect().width,history:document.querySelector('.table-wrap').scrollWidth,historyWidth:document.querySelector('.table-wrap').clientWidth}));
    assert.ok(layout.body<=layout.width,`${width}/${theme}/${screen}: page overflow ${JSON.stringify(layout)}`);
    if(screen==='calendar') assert.ok(layout.calendar<=layout.container,`${width}: clipped calendar`);
    if(screen==='history' && width<=700) assert.ok(layout.history<=layout.historyWidth,`${width}: history requires horizontal scrolling`);
    await page.screenshot({path:`${output}/${width}-${theme}-${screen}.png`,fullPage:true});
   }
   await page.locator('#settingsBtn').click();await page.waitForTimeout(250);
   assert.equal(await page.evaluate(()=>document.querySelector('.app').inert),true);
   assert.ok(await page.evaluate(()=>+getComputedStyle(document.querySelector('#settingsModal')).zIndex > (+getComputedStyle(document.querySelector('.tabs')).zIndex || 0)));
   await page.locator('#normInput').focus();await page.keyboard.press('Shift+Tab');
   assert.ok(await page.evaluate(()=>document.getElementById('settingsModal').contains(document.activeElement)));
   await page.screenshot({path:`${output}/${width}-${theme}-settings.png`,fullPage:true});
   await page.locator('#exportMonth').scrollIntoViewIfNeeded();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${width}/${theme}: export controls overflow`);
   await page.screenshot({path:`${output}/${width}-${theme}-export.png`,fullPage:true});
   await page.keyboard.press('Escape');assert.equal(await page.locator('#settingsModal').getAttribute('class'),'modal hidden');
   assert.equal(await page.evaluate(()=>document.querySelector('.app').inert),false);
   assert.equal(await page.evaluate(()=>document.activeElement.id),'settingsBtn');
   await ctx.close();count++;console.log(`PASS visual layout ${width}px/${theme}: four screens, history, modal layer and keyboard`);
  }
  assert.deepEqual(errors,[]);
  console.log(`Browser scenarios passed: ${count}; screenshots: ${output}`);
 } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
