/**
 * Multi-Account Google Apps Script Deployment Pipeline via clasp (Zero Browser / Zero Allow Popups)
 *
 * Usage:
 *   node online_exam/scripts/deploy_clasp.mjs                        # Deploy all workspaces (default + rru)
 *   node online_exam/scripts/deploy_clasp.mjs --target=rru           # Deploy only one workspace
 *   node online_exam/scripts/deploy_clasp.mjs --dry-run              # Verify auth, clone, target file & live smoke check without pushing
 *   node online_exam/scripts/deploy_clasp.mjs --desc="fix: ..."      # Custom deployment version description
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TEACHER_WORKSPACES } from '../js/gas_transport.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ONLINE_EXAM_DIR = path.resolve(__dirname, '..');
const CODE_GS_PATH = path.join(ONLINE_EXAM_DIR, 'Code.gs');
const CLASP_WIN_ENTRY = process.env.APPDATA
  ? path.join(process.env.APPDATA, 'npm', 'node_modules', '@google', 'clasp', 'build', 'src', 'index.js')
  : '';

function runClasp(args, { cwd = ONLINE_EXAM_DIR } = {}) {
  const execOpts = {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  };
  if (process.platform === 'win32' && CLASP_WIN_ENTRY && fs.existsSync(CLASP_WIN_ENTRY)) {
    return execFileSync(process.execPath, [CLASP_WIN_ENTRY, ...args], execOpts).trim();
  }
  const bin = process.platform === 'win32' ? 'clasp.cmd' : 'clasp';
  return execFileSync(bin, args, { ...execOpts, shell: process.platform === 'win32' }).trim();
}

function extractDeploymentId(ws) {
  if (ws.deploymentId) return String(ws.deploymentId).trim();
  const m = String(ws.gasUrl || '').match(/\/macros\/s\/([^/]+)\/exec/);
  return m ? m[1] : '';
}

function detectTargetScriptFile(tempDir) {
  const entries = fs.readdirSync(tempDir);
  const candidates = entries.filter((f) => /\.(js|gs)$/i.test(f));
  if (candidates.includes('รหัส.js')) return 'รหัส.js';
  if (candidates.includes('Code.js')) return 'Code.js';
  if (candidates.includes('Code.gs')) return 'Code.gs';
  if (candidates.length > 0) return candidates[0];
  return 'Code.js';
}

async function smokeCheckGasUrl(gasUrl) {
  if (!gasUrl) return { ok: false, error: 'Missing gasUrl' };
  const res = await fetch(gasUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'getExamCatalog' })
  });
  const data = await res.json();
  return {
    ok: res.ok && Boolean(data && data.ok),
    status: res.status,
    examCount: Array.isArray(data && data.exams) ? data.exams.length : 0
  };
}

async function deployWorkspace(ws, codeGsContent, { dryRun = false, desc = '' } = {}) {
  const { alias, label, projectId, gasUrl } = ws;
  const deploymentId = extractDeploymentId(ws);
  if (!projectId) throw new Error(`[${alias}] Missing projectId`);
  if (!deploymentId) throw new Error(`[${alias}] Could not extract deploymentId from gasUrl`);

  console.log(`\n📦 [${alias}] ${label} (${projectId})`);

  // 1. Check clasp auth for named user (-u <alias>)
  const authOut = runClasp(['-u', alias, 'show-authorized-user']);
  if (!/logged in as/i.test(authOut)) {
    throw new Error(
      `[${alias}] clasp user "${alias}" is not logged in. Run: clasp.cmd -u ${alias} login`
    );
  }
  console.log(`   - Auth: ${authOut.split(/\r?\n/)[0]}`);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `lockdown_clasp_${alias}_`));
  try {
    // 2. Clone remote project to preserve appsscript.json and detect remote main script filename
    runClasp(['-u', alias, 'clone', projectId], { cwd: tempDir });
    const targetFile = detectTargetScriptFile(tempDir);
    const targetPath = path.join(tempDir, targetFile);
    const prevContent = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8') : '';
    const sameContent = prevContent.replace(/\r\n/g, '\n') === codeGsContent.replace(/\r\n/g, '\n');

    console.log(
      `   - Target file: ${targetFile} (remote: ${prevContent.length} chars, local: ${codeGsContent.length} chars, identical: ${sameContent})`
    );
    console.log(`   - Deployment ID: ${deploymentId}`);

    if (dryRun) {
      const smoke = await smokeCheckGasUrl(gasUrl);
      console.log(`   - [DRY RUN] Skipping push/deploy. Live smoke: HTTP ${smoke.status}, ok=${smoke.ok}, exams=${smoke.examCount}`);
      if (!smoke.ok) throw new Error(`[${alias}] Live smoke check failed (HTTP ${smoke.status})`);
      return;
    }

    // 3. Overwrite script file and push
    fs.writeFileSync(targetPath, codeGsContent, 'utf8');
    const pushOut = runClasp(['-u', alias, 'push', '--force'], { cwd: tempDir });
    console.log(`   - Push: ${pushOut.split(/\r?\n/)[0]}`);

    // 4. Update existing Web App deployment in-place (preserves Web App URL)
    const versionDesc = desc || `deploy ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
    const deployOut = runClasp(
      ['-u', alias, 'deploy', '-i', deploymentId, '-d', versionDesc],
      { cwd: tempDir }
    );
    console.log(`   - Deploy: ${deployOut.split(/\r?\n/)[0]}`);

    // 5. Live HTTP smoke test
    const smoke = await smokeCheckGasUrl(gasUrl);
    if (!smoke.ok) {
      throw new Error(`[${alias}] Post-deploy smoke test failed (HTTP ${smoke.status})`);
    }
    console.log(`   ✓ [${alias}] Live verified: HTTP ${smoke.status}, ok=${smoke.ok}, exams=${smoke.examCount}`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const targetArg = args.find((a) => a.startsWith('--target='));
  const targetFilter = targetArg ? targetArg.slice('--target='.length).trim().toLowerCase() : '';
  const descArg = args.find((a) => a.startsWith('--desc='));
  const desc = descArg ? descArg.slice('--desc='.length).trim() : '';

  const codeGsContent = fs.readFileSync(CODE_GS_PATH, 'utf8');
  const targets = Object.values(TEACHER_WORKSPACES).filter(
    (ws) => ws.projectId && (!targetFilter || ws.alias === targetFilter)
  );
  if (targets.length === 0) {
    throw new Error(`No GAS deployment targets matched --target=${targetFilter}`);
  }

  console.log(
    `🚀 [clasp deploy] Deploying Code.gs to ${targets.length} workspace(s): ${targets.map((t) => t.alias).join(', ')}${dryRun ? ' (DRY RUN)' : ''}`
  );

  const failures = [];
  for (const ws of targets) {
    try {
      await deployWorkspace(ws, codeGsContent, { dryRun, desc });
    } catch (err) {
      console.error(`   ❌ [${ws.alias}] Failed: ${err.message}`);
      failures.push({ alias: ws.alias, error: err.message });
    }
  }

  if (failures.length > 0) {
    throw new Error(
      'Some GAS deployments failed: ' + failures.map((f) => `${f.alias}: ${f.error}`).join('; ')
    );
  }
  console.log('\n🎉 [clasp deploy] All GAS workspaces completed cleanly!');
}

main().catch((err) => {
  console.error('\n❌ [clasp deploy Error]:', err.message);
  process.exit(1);
});
