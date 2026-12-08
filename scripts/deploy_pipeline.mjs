/**
 * Unified Single-Session Deployment Pipeline
 * Enforces Option 2: Single Persistent Connection (At most ONE Allow Prompt)
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadBrowser } from 'file:///C:/Users/User/AppData/Local/npm-cache/_npx/15c61037b1978c83/node_modules/chrome-devtools-mcp/out/Default/gen/src/third_party/index.js';
import { TEACHER_WORKSPACES } from '../js/gas_transport.mjs';

const ROOT_DIR = 'D:\\oat\\ข้อสอบ\\กลาง2_2569\\online_exam';

/**
 * Deploy Code.gs and publish a new Web App version for a single GAS project tab.
 */
async function deploySingleGasProject(browser, pages, target, codeGsContent, { runSetup = false } = {}) {
  const { alias, label, projectId } = target;
  console.log(`\n📦 [Stage 1:${alias}] Updating & Deploying ${label} (${projectId})...`);
  const editUrl = `https://script.google.com/home/projects/${projectId}/edit`;
  let gasPage = pages.find(p => p.url().includes('script.google.com') && p.url().includes(projectId) && p.url().includes('/edit'));
  if (!gasPage) {
    const sameProjectTab = pages.find(p => p.url().includes('script.google.com') && p.url().includes(projectId));
    gasPage = sameProjectTab || (await browser.newPage());
    await gasPage.goto(editUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  }
  await gasPage.bringToFront();

  console.log('   - Waiting for Apps Script Monaco editor (URL:', gasPage.url(), ')...');
  try {
    await gasPage.waitForFunction(
      () => Boolean(window.monaco && window.monaco.editor && window.monaco.editor.getModels().length > 0),
      { timeout: 25000 }
    );
  } catch (waitErr) {
    throw new Error(`[${alias}] Monaco editor did not become ready on ${gasPage.url()} (${waitErr.message})`);
  }

  const replaceInfo = await gasPage.evaluate((newCode) => {
    if (!window.monaco || !window.monaco.editor) return { ok: false, reason: 'monaco missing' };
    const models = window.monaco.editor.getModels();
    if (!models || models.length === 0) return { ok: false, reason: 'no models' };
    const targetModel = models.find((m) => m.uri && String(m.uri).toLowerCase().includes('code')) || models[0];
    targetModel.setValue(newCode);
    return { ok: true, modelCount: models.length, length: targetModel.getValueLength() };
  }, codeGsContent);
  console.log('   - Monaco editor code replaced:', replaceInfo);
  if (!replaceInfo.ok) {
    throw new Error(`[${alias}] Failed to replace Code.gs in Monaco editor: ` + replaceInfo.reason);
  }

  // Save Ctrl+S
  await gasPage.keyboard.down('Control');
  await gasPage.keyboard.press('KeyS');
  await gasPage.keyboard.up('Control');
  await new Promise(r => setTimeout(r, 3000));

  // Optionally run initialSetup so sheet "รหัสครู" is auto-created if missing
  if (runSetup) {
    console.log('   - Running initialSetup() to ensure all required sheets exist...');
    await gasPage.evaluate(() => {
      const funcSelect = document.querySelector('[aria-label*="เลือกฟังก์ชัน"], [aria-label*="Select function"]');
      if (funcSelect) funcSelect.click();
    });
    await new Promise(r => setTimeout(r, 500));
    await gasPage.evaluate(() => {
      const opt = Array.from(document.querySelectorAll('[role="option"], li')).find(o => o.innerText && o.innerText.trim() === 'initialSetup');
      if (opt) opt.click();
    });
    await new Promise(r => setTimeout(r, 500));
    await gasPage.evaluate(() => {
      const runBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText && b.innerText.includes('เรียกใช้'));
      if (runBtn) runBtn.click();
    });
    await new Promise(r => setTimeout(r, 3000));
  }

  // Open Deploy -> Manage deployments
  console.log('   - Opening Manage Deployments dialog...');
  const deployMenuClicked = await gasPage.evaluate(() => {
    const candidates = Array.from(document.querySelectorAll('button, [role="button"]'));
    const btn = candidates.find(b => {
      const txt = (b.innerText || '').trim();
      const aria = (b.getAttribute('aria-label') || '').trim();
      return txt.includes('การทำให้ใช้งานได้') || aria.includes('การทำให้ใช้งานได้') || /\bDeploy\b/i.test(txt) || /\bDeploy\b/i.test(aria);
    }) || document.getElementById('ow15');
    if (btn) {
      btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return true;
    }
    return false;
  });
  if (!deployMenuClicked) throw new Error(`[${alias}] Deploy button not found in Apps Script toolbar`);
  await new Promise(r => setTimeout(r, 800));

  const manageClicked = await gasPage.evaluate(() => {
    const items = Array.from(document.querySelectorAll('.z80M1, [role="menuitem"]'));
    const manageItem = items.find(el => el.innerText && (el.innerText.includes('จัดการการทำให้ใช้งานได้') || el.innerText.includes('Manage deployments')));
    if (manageItem) {
      manageItem.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      manageItem.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      manageItem.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return true;
    }
    return false;
  });
  if (!manageClicked) throw new Error(`[${alias}] Manage deployments menu item not found`);
  await gasPage.waitForSelector('[role="dialog"]', { timeout: 10000 });
  await new Promise(r => setTimeout(r, 1500));

  // Click Edit icon
  const editClicked = await gasPage.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return false;
    const editBtn = Array.from(dialog.querySelectorAll('button, [role="button"]')).find(b => {
      const txt = (b.innerText || '').trim();
      const aria = (b.getAttribute('aria-label') || '').toLowerCase();
      return txt === 'edit' || txt === 'แก้ไข' || aria.includes('edit') || aria.includes('แก้ไข');
    });
    if (editBtn) {
      editBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      editBtn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      editBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return true;
    }
    return false;
  });
  if (!editClicked) throw new Error(`[${alias}] Edit deployment button not found in dialog`);
  await new Promise(r => setTimeout(r, 1500));

  // Click Version combobox -> select เวอร์ชันใหม่ / New version
  await gasPage.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return;
    const versionBox = Array.from(dialog.querySelectorAll('[role="combobox"]')).find(cb => cb.innerText && (cb.innerText.includes('เวอร์ชัน') || cb.innerText.toLowerCase().includes('version')));
    if (versionBox) {
      versionBox.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      versionBox.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      versionBox.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
  });
  await new Promise(r => setTimeout(r, 800));

  await gasPage.evaluate(() => {
    const newVerOpt = Array.from(document.querySelectorAll('[role="option"], li')).find(o => o.innerText && (o.innerText.trim().startsWith('เวอร์ชันใหม่') || o.innerText.trim().startsWith('New version')));
    if (newVerOpt) {
      newVerOpt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      newVerOpt.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      newVerOpt.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
  });
  await new Promise(r => setTimeout(r, 1000));

  // Click Deploy button inside dialog
  const finalDeployClicked = await gasPage.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return false;
    const deployBtn = Array.from(dialog.querySelectorAll('button')).find(b => b.innerText && (b.innerText.trim() === 'การทำให้ใช้งานได้' || b.innerText.trim() === 'Deploy'));
    if (deployBtn) {
      deployBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      deployBtn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      deployBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return true;
    }
    return false;
  });
  if (!finalDeployClicked) throw new Error(`[${alias}] Final Deploy button not found in dialog`);

  // Poll for deployment completion
  let deployed = false;
  for (let i = 0; i < 30; i++) {
    await new Promise(r => setTimeout(r, 1000));
    const done = await gasPage.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      if (!dialog) return false;
      const text = dialog.innerText;
      const doneBtn = Array.from(dialog.querySelectorAll('button')).find(b => b.innerText && (b.innerText.trim() === 'เสร็จสิ้น' || b.innerText.trim() === 'Done'));
      if (doneBtn || text.includes('อัปเดตการทำให้ใช้งานได้แล้ว') || text.includes('การทำให้ใช้งานได้ได้รับการอัปเดต') || text.includes('Deployment successfully updated')) {
        if (doneBtn) doneBtn.click();
        return true;
      }
      return false;
    });
    if (done) {
      deployed = true;
      console.log(`   ✓ [${alias}] GAS Deployed successfully in ${i + 1}s!`);
      break;
    }
  }
  if (!deployed) {
    throw new Error(`[${alias}] Timed out waiting for GAS deployment confirmation`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const skipGas = args.includes('--skip-gas');
  const skipReload = args.includes('--skip-reload');
  const runSetup = args.includes('--run-setup');
  const targetArg = args.find(a => a.startsWith('--target='));
  const targetFilter = targetArg ? targetArg.slice('--target='.length).trim().toLowerCase() : '';

  const portFile = 'C:\\Users\\User\\AppData\\Local\\Google\\Chrome\\User Data\\DevToolsActivePort';
  if (!fs.existsSync(portFile)) {
    throw new Error('Chrome DevToolsActivePort file not found. Ensure Chrome is running.');
  }

  const lines = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
  const { puppeteer } = await loadBrowser();
  const wsUrl = `ws://127.0.0.1:${lines[0].trim()}${lines[1].trim()}`;

  console.log('🚀 [Pipeline] Connecting to Chrome in ONE single persistent session...');
  const browser = await puppeteer.connect({ browserWSEndpoint: wsUrl });

  try {
    const pages = await browser.pages();

    // ==========================================
    // STAGE 1: Google Apps Script Update & Deploy (all registered workspaces)
    // ==========================================
    if (!skipGas) {
      const codeGsContent = fs.readFileSync(path.join(ROOT_DIR, 'Code.gs'), 'utf8');
      const targets = Object.values(TEACHER_WORKSPACES).filter(
        ws => ws.projectId && (!targetFilter || ws.alias === targetFilter)
      );
      if (targets.length === 0) {
        throw new Error(`No GAS deployment targets matched --target=${targetFilter}`);
      }
      const failures = [];
      for (const target of targets) {
        try {
          await deploySingleGasProject(browser, await browser.pages(), target, codeGsContent, { runSetup });
        } catch (err) {
          console.error(`   ❌ [${target.alias}] Deploy failed: ${err.message}`);
          failures.push({ alias: target.alias, error: err.message });
        }
      }
      if (failures.length > 0) {
        throw new Error('Some GAS deployments failed: ' + failures.map(f => `${f.alias}: ${f.error}`).join('; '));
      }
    }

    // ==========================================
    // STAGE 2: Refresh Exam Page
    // ==========================================
    if (!skipReload) {
      console.log('\n🔄 [Stage 2] Refreshing live exam page...');
      const examPage = pages.find(p => p.url().includes('lockdown-exam-system') && !p.url().includes('github.com'));
      if (examPage) {
        await examPage.setCacheEnabled(false);
        await examPage.goto('https://trairat07570017.github.io/lockdown-exam-system/?reset=1', { waitUntil: 'domcontentloaded' });
        console.log('   ✓ Exam page refreshed and reset.');
      }
    }

    console.log('\n🎉 [Pipeline] Finished cleanly in ONE session!');
  } finally {
    await browser.disconnect();
    console.log('🔌 [Pipeline] Chrome disconnected.');
  }
}

main().catch(err => {
  console.error('\n❌ [Pipeline Error]:', err.message);
  process.exit(1);
});
