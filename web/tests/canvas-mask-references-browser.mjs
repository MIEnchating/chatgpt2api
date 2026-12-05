import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const baseURL = process.env.CANVAS_BROWSER_URL || 'http://127.0.0.1:8002';
const stamp = '2026-12-05T00:00:00Z';
const model = 'gpt-image-2.6-flare';
try {
 const context = await browser.newContext({viewport:{width:1440,height:1000}});
 try {
  const page=await context.newPage(), errors=[], requests=[];
  let pixels, failUpload=false;
  const source={id:'source',type:'image',title:'原图',prompt:'小猫',url:'/api/files/source/content',storage_key:'server:source',x:200,y:150,width:300,height:300,scale_x:1,scale_y:1,generation_model:model,generation_status:'success',generation_size:'1024x1024'};
  let doc={id:'canvas-mask-fixture',version:1,revision:1,title:'局部编辑验证',nodes:[source],connections:[],viewport:{zoom:1,x:0,y:0},agent_panel:{open:false,width:420,mode:'docked'},agent_sessions:[]};
  page.on('pageerror',error=>errors.push(error.message));
  await context.route(url=>url.origin===new URL(baseURL).origin,async route=>{
   const req=route.request(), {pathname}=new URL(req.url());
   if(pathname==='/__mask')return route.fulfill({contentType:'text/html',body:'<html><body>Mask fixture</body></html>'});
   if(!/^\/(api|auth)\//.test(pathname))return route.fulfill({response:await route.fetch({maxRetries:2})});
   if(pathname.startsWith('/api/files/')&&req.method()==='GET')return route.fulfill({contentType:'image/png',body:pixels});
   let json={items:[],config:{},preferences:{},data:[]};
   if(pathname==='/auth/session')json={credential_id:'mask',role:'admin',subject_id:'mask',name:'局部编辑验证',menus:[]};
   if(pathname==='/api/model-config')json={config:{image_models:[model],text_models:[],video_models:[],audio_models:[],image_model_definitions:[],video_model_contracts:[]}};
   if(pathname==='/api/profile/image-generation-preferences')json={preferences:{default_image_model:model,default_image_relay_token_names:['test'],stream:false}};
   if(pathname==='/api/profile/upstream-models')json={data:[{id:model}]};
   if(pathname==='/api/files'&&req.method()==='POST'){
    requests.push({kind:'upload',bytes:req.postDataBuffer().length});
    if(failUpload)return route.fulfill({status:500,json:{detail:'模拟存储不可用'}});
    json={object:{url:'/api/files/mask/content',storageKey:'server:mask',width:128,height:128,bytes:pixels.length,mimeType:'image/png'}};
   }
   if(pathname==='/api/canvas'){
    if(req.method()==='PUT'){
     const body=req.postDataJSON();
     for(const node of body.nodes)for(const reference of node.generation_reference_urls||[]){
      assert.ok(!reference.startsWith('data:')&&!reference.startsWith('blob:'));
      assert.ok(reference.length<=4096);
     }
     requests.push({kind:'save',body});doc={...body,revision:doc.revision+1};
    }
    json={document:doc,projects:[{id:doc.id,title:doc.title,revision:doc.revision}],active_project_id:doc.id};
   }
   if(pathname==='/api/creation-tasks/image-edits'){
    requests.push({kind:'generate'});
    json={id:'mask-task',status:'success',data:[{url:'/api/files/result/content',storageKey:'server:result',width:128,height:128}]};
   }
   await route.fulfill({json});
  });
  await page.goto(`${baseURL}/__mask`);
  pixels=Buffer.from(await page.evaluate(()=>{
   const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;
   const ctx=canvas.getContext('2d'), image=ctx.createImageData(128,128);
   for(let i=0;i<image.data.length;i+=4){image.data[i]=i%251;image.data[i+1]=(i*13)%253;image.data[i+2]=(i*17)%255;image.data[i+3]=255;}
   ctx.putImageData(image,0,0);return canvas.toDataURL('image/png').split(',')[1];
  }),'base64');
  assert.ok(pixels.length>4096);
  await page.goto(`${baseURL}/canvas/mask-fixture`);
  const node=page.locator('[data-node-id="source"]');
  await node.waitFor();
  await node.click();
  await page.getByRole('button',{name:'局部编辑',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'局部重绘',exact:true});
  const preview=dialog.locator('canvas').last();await preview.waitFor();
  const bounds=await preview.boundingBox();
  await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);await page.mouse.down();await page.mouse.move(bounds.x+bounds.width*.6,bounds.y+bounds.height*.6);await page.mouse.up();
  await dialog.getByRole('textbox').fill('换成绿色');
  await dialog.getByRole('button',{name:'AI 修改',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('[data-node-id]').length===2);
  await page.waitForTimeout(1000);
  assert.equal(requests.filter(x=>x.kind==='upload').length,1);
  assert.equal(requests.filter(x=>x.kind==='generate').length,1);
  assert.ok(requests.findIndex(x=>x.kind==='upload')<requests.findIndex(x=>x.kind==='save'&&x.body.nodes.length===2));
  assert.ok(requests.some(x=>x.kind==='save'&&x.body.nodes.some(n=>n.generation_reference_urls?.[0]==='/api/files/mask/content')));
  assert.equal(await page.locator('[data-canvas-save-error]').count(),0);
  await page.reload();await page.locator('[data-node-id]').nth(1).waitFor();
  assert.equal(await page.locator('[data-canvas-save-error]').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS large local mask uses site storage before persisting or generating; reference survives reload without a save error');
 }finally{await context.unrouteAll({behavior:'ignoreErrors'});await context.close();}
}finally{await browser.close();}
