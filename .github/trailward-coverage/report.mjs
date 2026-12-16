import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { expect } from '@playwright/test';
import instrumentation from 'istanbul-lib-instrument';
import coverage from 'istanbul-lib-coverage';
import { edgeCases } from './edge-cases.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const files = (await fs.readdir(path.join(root, 'src'))).filter(name =>
  name.endsWith('.ts') && !name.endsWith('.d.ts') && !name.endsWith('.test.ts')).map(name => 'src/' + name).sort();
const shipped = process.argv.includes('--uninstrumented');
const layouts = {};
const output = new Map();
for (const file of files) {
  const instrumenter = instrumentation.createInstrumenter({ parserPlugins:['typescript'], esModules:true });
  output.set(file, instrumenter.instrumentSync(await fs.readFile(path.join(root,file),'utf8'),file));
  layouts[file] = instrumenter.lastFileCoverage();
}
const merged = coverage.createCoverageMap(layouts);
const server = await createServer({
  root, server:{ host:'127.0.0.1', port:0 },
  plugins: shipped ? [] : [{
    name:'trailward-authored-coverage', enforce:'pre',
    transform(_code,id) {
      const key=path.relative(root,id).split(path.sep).join('/');
      const code=output.get(key);
      if (code) return { code, map:null };
    }
  }]
});
let browser;
try {
  await server.listen();
  const origin='http://127.0.0.1:'+server.httpServer.address().port;
  browser=await chromium.launch({executablePath:process.env.TRAILWARD_CHROMIUM,chromiumSandbox:process.env.COVERAGE_LOCAL_SANDBOX==="1"});
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror', error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.goto(origin+(shipped ? "/" : "/dev.html"));

  await page.getByLabel("Leader").fill("Ada");
  await page.getByLabel("Second traveler").fill("Ben");
  await page.getByLabel("Third traveler").fill("Clara");
  await page.getByLabel("Fourth traveler").fill("Drew");
  await page.getByLabel("Profession").selectOption("trader");
  await page.getByRole("button", { name: "Start Journey" }).click();

  await expect(page.getByRole("heading", { name: "Riverbend Landing" })).toBeVisible();
  await page.getByRole("button", { name: "Hunt" }).click();
  await expect(page.getByText(/spoiled before it could be packed/)).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Resume Journey" }).click();
  await expect(page.getByText(/spoiled before it could be packed/)).toBeVisible();
  await page.getByLabel("Route branch").selectOption("ridge-cutoff");
  await page.getByRole("button", { name: "Travel to Prairie Lantern Fort" }).click();
  await page.getByRole("button", { name: "Hire ferry" }).click();
  await expect(page.getByText(/safe but costly/)).toBeVisible();

  for (let i = 0; i < 4; i += 1) {
    await page.getByRole("button", { name: /Travel to/ }).click();
  }

  await expect(page.getByRole("heading", { name: "Arrival" })).toBeVisible();
  await expect(page.getByText(/Trail Score/)).toBeVisible();
  await page.getByRole("button", { name: "Trail Ledger" }).click();
  await expect(page.getByText(/Willowglass Valley/)).toBeVisible();
  if (!shipped && !process.argv.includes('--baseline')) {
    await page.getByRole("button", { name: "Back to Trail" }).click();
    await page.getByRole("button", { name: "Trail Ledger" }).click();
    await expect(page.locator('.ledger-list li')).toHaveCount(1);
    await page.getByRole("button", { name: "Back to Trail" }).click();
    await page.getByRole("button", { name: "New Journey" }).click();
    await expect(page.getByRole("button", { name: "Resume Journey" })).toHaveCount(0);
    await page.getByLabel("Leader").fill("<b>Ada & Ben</b>");
    await page.getByLabel("Profession").selectOption("scout");
    await page.getByRole("button", { name: "Start Journey" }).click();
    await expect(page.locator('.travelers strong').first()).toHaveText("<b>Ada & Ben</b>");
    await expect(page.locator('.travelers strong b')).toHaveCount(0);
    const checks = await page.evaluate(async () => {
      const m = await import('/src/journey.ts');
      const create = (profession, month) => m.createJourney({ profession, month,
        travelerNames:['Ada','Ben','Clara','Drew'], supplies:m.suppliesForProfession(profession) });
      const original = create('homesteader','March');
      const scout = create('scout','May');
      const survival = m.travelToNextLandmark({ ...scout, pace:'hard', rations:'meager',
        activeBranch:null, supplies:{ ...scout.supplies, food:0 },
        travelers:scout.travelers.map((p,i) => i === 0 ? { ...p, health:38, conditions:['injured'] }
          : i === 1 ? { ...p, health:0, alive:false } : { ...p, health:1 }) });
      const failure = m.travelToNextLandmark({ ...original, rations:'full', supplies:{ ...original.supplies, food:0 },
        travelers:original.travelers.map(p => ({ ...p, health:1 })) });
      const atEnd = { ...survival, landmarkIndex:m.route.length-1 };
      const arrived = m.travelToNextLandmark(atEnd);
      const homesteadArrival = m.travelToNextLandmark({ ...original, landmarkIndex:m.route.length-1 });
      const finalFailure = m.travelToNextLandmark({ ...failure, ending:null, landmarkIndex:m.route.length-1 });
      const ledger = m.addEndingToLedger([], failure);
      const dry = m.route.findIndex(x => x.biome.includes('dry'));
      const mountain = m.route.findIndex(x => x.biome.includes('mountain'));
      const dryHunt = m.hunt({ ...original, landmarkIndex:dry }, { accuracy:0.75, shots:4 });
      const mountainHunt = m.hunt({ ...scout, landmarkIndex:mountain }, { accuracy:0.75, shots:4 });
      const emptyHunt = m.hunt(original,{ accuracy:1,shots:0 });
      const crossings = ['ford','caulk','wait'].map(method => m.resolveCrossing(scout,{method,riskRoll:0}));
      return {
        oldSaveDefaults:m.reviveJourney(JSON.stringify({ ...original, activeBranch:null })).activeBranch.id === m.routeBranches[0].id,
        unknownRouteDefaults:m.chooseRouteBranch(original,'retired-route').activeBranch.id === m.routeBranches[0].id,
        dryAndMountainPresent:dry>=0 && mountain>=0,
        hunterDifferences:dryHunt.supplies.food-original.supplies.food===38 && mountainHunt.supplies.food-scout.supplies.food===48,
        emptyHuntKeepsSupplies:emptyHunt.supplies === original.supplies && /No ammunition/.test(emptyHunt.log[0]),
        endingsLockPlay:m.hunt(failure,{accuracy:1,shots:1})===failure && m.travelToNextLandmark(failure)===failure &&
           m.resolveCrossing(failure,{method:'wait',riskRoll:1})===failure,
        crossingDamage:crossings.map(x=>scout.wagon.integrity-x.wagon.integrity).join(',')==='36,28,10',
        crossingIsFinal:m.resolveCrossing(crossings[0],{method:'ferry',riskRoll:1})===crossings[0],
        hardshipAndLoss:survival.travelers[0].health<38 && survival.travelers[1].health===0 && survival.travelers[2].alive===false && survival.travelers[2].conditions.includes('trail fever'),
        fullPartyLoss:failure.ending.kind==='failure' && failure.score===0 && ledger[0].memorials.length===4,
        unfinishedNotAdded:m.addEndingToLedger(ledger,original)===ledger,
        singletonArrival:arrived.ending.kind==='arrival' && /^1 traveler reached/.test(arrived.ending.summary) && arrived.score>0,
        otherArrival:homesteadArrival.ending.kind==='arrival' && homesteadArrival.score>0 && finalFailure.ending.kind==='failure'
      };
    });
    for (const [name, passed] of Object.entries(checks)) assert.equal(passed, true, name);
  }

  assert.deepEqual(errors, []);
  const observed = await page.evaluate(() => globalThis.__coverage__);
  if (!shipped) {
    assert.ok(observed);
    merged.merge(observed);
    if (!process.argv.includes('--baseline')) {
      await edgeCases(browser, origin, async (scenario) => {
        const counts = await scenario.evaluate(() => globalThis.__coverage__);
        assert.ok(counts, 'Missing authored coverage for scenario');
        merged.merge(counts);
      });
    }
    console.log(JSON.stringify({ summary:merged.getCoverageSummary().toJSON(), files:merged.toJSON() }));
  }
} finally {
  await browser?.close();
  await server.close();
}
