import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

// Reuse the Vite source server and an existing Playwright installation.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const baseURL = process.env.CONTROL_TEST_URL || "http://127.0.0.1:8002";
const screenshotDir = process.env.CONTROL_SCREENSHOTS;
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
const html = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/src/app/globals.css"></head><body><div id="root"></div><script type="module">
import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>t=>t;window.__vite_plugin_react_preamble_installed__=true;
const React=(await import('/node_modules/.vite/deps/react.js')).default;
const {createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default;
const {Button}=await import('/src/components/ui/button.tsx');
const {Toggle}=await import('/src/components/ui/toggle.tsx');
const {ToggleGroup,ToggleGroupItem}=await import('/src/components/ui/toggle-group.tsx');
const {InputGroup,InputGroupAddon,InputGroupButton}=await import('/src/components/ui/input-group.tsx');
const {Select,SelectTrigger,SelectValue,SelectContent,SelectItem}=await import('/src/components/ui/select.tsx');
const {ModelPicker}=await import('/src/components/model-picker.tsx');
const {TooltipButton,TooltipProvider}=await import('/src/components/ui/tooltip.tsx');
const {Combobox,ComboboxInput}=await import('/src/components/ui/combobox.tsx');
const {Tabs,TabsList,TabsTrigger}=await import('/src/components/ui/tabs.tsx');
const {Checkbox}=await import('/src/components/ui/checkbox.tsx');
const {RadioGroup,RadioGroupItem}=await import('/src/components/ui/radio-group.tsx');
const {Switch}=await import('/src/components/ui/switch.tsx');
const {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuRadioGroup,DropdownMenuRadioItem,DropdownMenuCheckboxItem}=await import('/src/components/ui/dropdown-menu.tsx');
const {ComboboxContent,ComboboxList,ComboboxItem}=await import('/src/components/ui/combobox.tsx');
const {Table,TableBody,TableRow,TableCell}=await import('/src/components/ui/table.tsx');
const e=React.createElement;window.clicks=0;
function App(){return e(TooltipProvider,null,e('main',{className:'p-8 text-foreground'},e('span',{id:'foreground'},'Foreground'),e('div',{className:'text-muted-foreground flex flex-wrap items-center gap-4'},
...['default','outline','secondary','ghost','destructive','link'].map(variant=>e(Button,{key:variant,variant,'data-test':variant,onClick:()=>window.clicks++},variant)),
e(Button,{variant:'outline',disabled:true,'data-test':'disabled'},'Disabled'),
e(Button,{variant:'ghost',className:'text-destructive','data-test':'semantic'},'Destructive override'),
e(Toggle,{'data-test':'toggle'},'Toggle'),
e(Toggle,{disabled:true,'data-test':'disabled-toggle'},'Disabled toggle'),
e(ToggleGroup,{type:'single'},e(ToggleGroupItem,{value:'option','data-test':'toggle-group'},'Toggle group')),
e(TooltipButton,{tooltip:'Tooltip action','data-test':'tooltip'},'Icon'),
e(TooltipButton,{tooltip:'Disabled action',disabled:true,'data-test':'disabled-hint'},'D'),
e(Button,{style:{position:'fixed',left:32,bottom:60},'data-tooltip':'Navigation','data-tooltip-side':'right','data-test':'navigation','aria-describedby':'foreground'},'Nav'),
e(ModelPicker,{label:'Model',value:'text-model',options:['text-model','other-model'],onValueChange:()=>{}}),
e(Select,{defaultValue:'current'},e(SelectTrigger,{'data-test':'select'},e(SelectValue)),e(SelectContent,null,e(SelectItem,{value:'current'},'Current selection'),e(SelectItem,{value:'other'},'Other option'))),
e(Select,{defaultValue:'current',disabled:true},e(SelectTrigger,{'data-test':'disabled-select'},e(SelectValue)),e(SelectContent,null,e(SelectItem,{value:'current'},'Current selection'))),
e(Select,null,e(SelectTrigger,{'data-test':'placeholder'},e(SelectValue,{placeholder:'Choose'})),e(SelectContent,null,e(SelectItem,{value:'value'},'Value'))),
e(InputGroup,null,e(InputGroupAddon,{align:'block-end'},e(InputGroupButton,{'data-test':'input-action'},'Input action'))),
e(Combobox,{items:['one']},e(ComboboxInput,{'aria-label':'Combobox'})),
e(Button,{variant:'outline','aria-pressed':true,'data-test':'pressed'},'Pressed'),
e(TooltipButton,{tooltip:'Pressed with tooltip','aria-pressed':true,'data-test':'tooltip-pressed'},'Chosen'),
e(Tabs,{defaultValue:'selected'},e(TabsList,null,e(TabsTrigger,{value:'selected','data-test':'tab'},'Selected tab'),e(TabsTrigger,{value:'other'},'Other tab'))),
e(Checkbox,{defaultChecked:true,'aria-label':'Checked checkbox','data-test':'checkbox'}),
e(RadioGroup,{defaultValue:'selected'},e(RadioGroupItem,{value:'selected','aria-label':'Selected radio','data-test':'radio'})),
e(Switch,{defaultChecked:true,'aria-label':'Enabled switch','data-test':'switch'}),
e(DropdownMenu,null,e(DropdownMenuTrigger,{asChild:true},e(Button,{variant:'outline'},'Menu selection')),e(DropdownMenuContent,null,e(DropdownMenuRadioGroup,{value:'selected'},e(DropdownMenuRadioItem,{value:'selected'},'Selected item'),e(DropdownMenuRadioItem,{value:'other'},'Other item')),e(DropdownMenuCheckboxItem,{checked:true},'Checked item'))),
e(Table,null,e(TableBody,null,e(TableRow,{'data-state':'selected','data-test':'selected-row'},e(TableCell,null,'Selected row')),e(TableRow,{'data-test':'plain-row'},e(TableCell,null,'Plain row')))),
e(Combobox,{items:['selected','other'],defaultValue:'selected'},e(ComboboxInput,{'aria-label':'Selected combobox'}),e(ComboboxContent,null,e(ComboboxList,null,item=>e(ComboboxItem,{key:item,value:item},item))))
)));}
createRoot(document.getElementById('root')).render(e(App));
</script></body></html>`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox"] });
try {
  const context = await browser.newContext();
  try {
    const page = await context.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/__control-states", route => route.fulfill({ contentType: "text/html; charset=utf-8", body: html }));
    await page.route("**/api/model-config", route => route.fulfill({ json: { config: { text_models: ["text-model"], image_models: [], video_models: [], audio_models: [] } } }));
    await context.route(url => url.origin === new URL(baseURL).origin && !/^\/(api|auth|__control-states)/.test(url.pathname), async route => {
      const response = await route.fetch({ maxRetries: 2 });
      await route.fulfill({ response });
    });
    await page.goto(`${baseURL}/__control-states`);
    await page.locator('[data-test="outline"]').waitFor();
    const tooltip = page.getByRole("tooltip");
    const icon = page.locator('[data-test="tooltip"]');
    const disabledHint = page.locator('[data-test="disabled-hint"]');
    const navigation = page.locator('[data-test="navigation"]');
    const expectHint = async text => {
      await tooltip.filter({ hasText: text }).waitFor();
      await page.locator('[data-slot="tooltip-content"][data-state="closed"]').waitFor({ state: "detached" });
      assert.deepEqual(await tooltip.allTextContents(), [text]);
    };

    await icon.hover();
    await expectHint("Tooltip action");
    await disabledHint.hover();
    await expectHint("Disabled action");
    assert.equal(await disabledHint.isDisabled(), true);
    await page.mouse.move(1400, 850);
    await tooltip.waitFor({ state: "hidden" });

    await page.locator('[data-test="toggle-group"]').focus();
    await page.keyboard.press("Tab");
    await expectHint("Tooltip action");
    await navigation.hover();
    await expectHint("Navigation");
    assert.equal(await tooltip.getAttribute("data-side"), "right");
    assert.equal(await navigation.getAttribute("aria-describedby"), "foreground " + await tooltip.getAttribute("id"));
    await navigation.evaluate(el => el.dataset.tooltip = "long_".repeat(60));
    await expectHint("long_".repeat(60));
    assert.ok(await tooltip.evaluate(el => el.scrollWidth <= el.clientWidth && getComputedStyle(el).pointerEvents === "none"));
    await page.keyboard.press("Escape");
    await tooltip.waitFor({ state: "hidden" });
    assert.equal(await navigation.getAttribute("aria-describedby"), "foreground");

    await icon.hover();
    await expectHint("Tooltip action");
    await page.mouse.down();
    await tooltip.waitFor({ state: "hidden" });
    await page.mouse.up();
    await navigation.hover();
    await navigation.click();
    await page.waitForTimeout(400);
    assert.equal(await tooltip.count(), 0);
    await page.mouse.move(1400, 850);
    await navigation.dispatchEvent("pointerover", { pointerType: "touch" });
    await page.waitForTimeout(400);
    assert.equal(await tooltip.count(), 0);
    await navigation.hover();
    await expectHint("long_".repeat(60));
    await navigation.evaluate(el => el.removeAttribute("data-tooltip"));
    await tooltip.waitFor({ state: "hidden" });
    console.log("PASS shared tooltip switching, focus, dismissal, disabled controls, touch, dynamic content and text wrapping");

    for (const theme of ["light", "dark"]) {
      await page.evaluate(theme => document.documentElement.className = theme, theme);
      await page.mouse.move(1400, 850);
      await page.waitForTimeout(250);
      const foreground = await page.locator("#foreground").evaluate(el => getComputedStyle(el).color);
      const heights = await page.locator('[data-test="default"], [data-test="outline"], [data-test="secondary"]').evaluateAll(buttons =>
        buttons.map(button => {
          const style = getComputedStyle(button);
          const inset = style.backgroundClip === "padding-box" && style.borderColor === "rgba(0, 0, 0, 0)"
            ? parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth) : 0;
          return button.getBoundingClientRect().height - inset;
        }));
      assert.equal(heights.length, 3);
      assert.equal(new Set(heights).size, 1, `${theme} filled and outlined buttons must have the same visible height`);
      for (const test of ["outline", "ghost", "toggle", "toggle-group", "tooltip", "select", "input-action"]) {
        const control = page.locator(`[data-test="${test}"]`);
        const state = await control.evaluate(el => ({ color: getComputedStyle(el).color, opacity: getComputedStyle(el).opacity, disabled: el.matches(":disabled") }));
        assert.deepEqual(state, { color: foreground, opacity: "1", disabled: false }, `${theme} ${test}`);
      }
      const model = page.getByRole("button", { name: "Model", exact: true });
      assert.equal(await model.evaluate(el => getComputedStyle(el).color), foreground);
      for (const test of ["disabled", "disabled-toggle", "disabled-select"]) {
        const disabled = page.locator(`[data-test="${test}"]`);
        assert.equal(await disabled.isDisabled(), true);
        assert.equal(await disabled.evaluate(el => getComputedStyle(el).opacity), "0.5");
      }
      assert.equal(await page.locator('[data-slot="input-group"]').last().getByRole("button").last().evaluate(el => getComputedStyle(el).color), foreground);
      assert.notEqual(await page.locator('[data-test="placeholder"]').evaluate(el => getComputedStyle(el).color), foreground);
      assert.notEqual(await page.locator('[data-test="semantic"]').evaluate(el => getComputedStyle(el).color), foreground);
      assert.equal(await page.locator('[data-test="semantic"]').evaluate(el => getComputedStyle(el).color), await page.locator('[data-test="destructive"]').evaluate(el => getComputedStyle(el).color));
      async function assertSelected(control) {
        await page.waitForTimeout(200);
        const contrast = await control.evaluate(el => {
          const canvas = document.createElement('canvas'), context = canvas.getContext('2d');
          const rgb = color => { context.fillStyle = color; context.fillRect(0,0,1,1); return [...context.getImageData(0,0,1,1).data].slice(0,3).map(x => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); };
          const luminance = color => { const c = rgb(color); return .2126*c[0]+.7152*c[1]+.0722*c[2]; };
          const background = luminance(getComputedStyle(el).backgroundColor);
          const textElements = [el, ...el.querySelectorAll('*')].filter(node => node === el || [...node.childNodes].some(child => child.nodeType === Node.TEXT_NODE && child.textContent.trim()));
          return Math.min(...textElements.map(node => {
            const foreground = luminance(getComputedStyle(node).color);
            return (Math.max(background, foreground)+.05)/(Math.min(background, foreground)+.05);
          }));
        });
        assert.ok(contrast >= 4.5, `${theme} selected text contrast ${contrast}`);
      }
      const rowState = await page.locator('[data-test="selected-row"]').evaluate(el => ({ background: getComputedStyle(el).backgroundColor, shadow: getComputedStyle(el).boxShadow }));
      assert.match(rowState.shadow, /inset/);
      assert.notEqual(rowState.background, await page.locator('[data-test="plain-row"]').evaluate(el => getComputedStyle(el).backgroundColor));
      await page.locator('[data-test="outline"]').click();
      await page.locator('[data-test="toggle"]').click();
      assert.equal(await page.locator('[data-test="toggle"]').getAttribute('aria-pressed'), 'true');
      await page.locator('[data-test="toggle"]').hover();
      for (const test of ['toggle','pressed','tooltip-pressed','tab','checkbox','radio']) await assertSelected(page.locator(`[data-test="${test}"]`));
      await page.locator('[data-test="toggle-group"]').click();
      assert.equal(await page.locator('[data-test="toggle-group"]').getAttribute('data-state'), 'on');
      await assertSelected(page.locator('[data-test="toggle-group"]'));
      if (screenshotDir) await page.screenshot({ path: `${screenshotDir}/selected-controls-${theme}.png` });
      await page.locator('[data-test="toggle"]').click();
      await page.locator('[data-test="toggle-group"]').click();
      await model.click();
      const selectedModel = page.getByRole('option', { name: 'text-model', exact: true });
      await selectedModel.waitFor();
      await page.getByRole('option', { name: 'other-model', exact: true }).hover();
      assert.equal(await selectedModel.getAttribute('data-checked'), 'true');
      assert.equal(await selectedModel.evaluate(el => getComputedStyle(el).boxShadow), 'none');
      await page.keyboard.press('Escape');
      await page.locator('[data-test="select"]').click();
      const selectedOption = page.getByRole('option', { name: 'Current selection', exact: true });
      await selectedOption.waitFor();
      assert.equal(await selectedOption.getAttribute('data-state'), 'checked');
      assert.equal(await selectedOption.evaluate(el => getComputedStyle(el).boxShadow), 'none');
      const otherOption = page.getByRole('option', { name: 'Other option', exact: true });
      await otherOption.hover();
      await expectHint("Other option");
      assert.ok(await tooltip.evaluate(el => {
        const menu = document.querySelector('[data-slot="select-content"]');
        return Number(getComputedStyle(el.parentElement).zIndex) > Number(getComputedStyle(menu).zIndex);
      }));
      assert.equal(await selectedOption.getAttribute('data-state'), 'checked');
      await page.keyboard.press('Escape');
      await tooltip.waitFor({ state: "hidden" });
      assert.equal(await otherOption.isVisible(), true);
      assert.equal(await selectedOption.evaluate(el => getComputedStyle(el).boxShadow), 'none');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Menu selection', exact: true }).click();
      const menuItem = page.getByRole('menuitemradio', { name: 'Selected item', exact: true });
      await menuItem.waitFor();
      assert.equal(await menuItem.getAttribute('aria-checked'), 'true');
      assert.equal(await menuItem.evaluate(el => getComputedStyle(el).boxShadow), 'none');
      assert.equal(await page.getByRole('menuitemcheckbox', { name: 'Checked item', exact: true }).getAttribute('aria-checked'), 'true');
      await page.keyboard.press('Escape');
      await page.getByRole('combobox', { name: 'Selected combobox', exact: true }).click();
      const comboboxItem = page.getByRole('option', { name: 'selected', exact: true });
      await comboboxItem.waitFor();
      assert.equal(await comboboxItem.getAttribute('aria-selected'), 'true');
      assert.equal(await comboboxItem.evaluate(el => getComputedStyle(el).boxShadow), 'none');
      await page.keyboard.press('Escape');
      console.log(`PASS ${theme}: enabled controls, disabled opacity, semantic colors, placeholder, selected controls and menus meet 4.5:1 contrast, with disabled and hover states preserved`);
    }
    assert.equal(await page.evaluate(() => window.clicks), 2);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
} finally { await browser.close(); }
