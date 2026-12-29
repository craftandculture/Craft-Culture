import checkBoe from './checkBoe';
import checkIdentity from './checkIdentity';
import checkOwner from './checkOwner';
import checkPack from './checkPack';
import checkPrice from './checkPrice';
import checkRepacks from './checkRepacks';
import { MAX_LABEL_RETIREMENTS, MAX_SAFE_FIXES } from '../constants/stockCheckSettings';
import type { StockCheckFix, StockCheckInputs } from '../types/StockCheck';

/**
 * Run every check over one run's data: what goes to review, and what the
 * checker may fix on its own
 *
 * Pure, so every rule can be tested against fixtures. A field is fixed once
 * per run (the repack check goes before the plain BOE copy, so a repacked
 * line takes its own source's BOE first). More than `MAX_SAFE_FIXES` fixes
 * (leftover-label retirements counted apart, against `MAX_LABEL_RETIREMENTS`)
 * and none are offered for applying: a rule gone wrong must not rewrite the
 * cellar overnight, so the run reports instead.
 *
 * @example
 *   const plan = planStockChecks(await loadStockCheckInputs());
 *   plan.capped; // true when too many fixes were due
 *
 * @param inputs - The run's loaded data
 * @returns Findings, every safe fix found, the fixes to apply, and whether the cap held them back
 */
const planStockChecks = (inputs: StockCheckInputs) => {
  const repacks = checkRepacks(inputs);
  const outcomes = [
    checkIdentity(inputs),
    checkPack(inputs),
    checkOwner(inputs),
    checkPrice(inputs),
    repacks,
    checkBoe(inputs, repacks.targetIds),
  ];

  const findings = outcomes.flatMap((o) => o.findings);

  // One fix per field per record; repack fixes come before the plain BOE copy
  const ordered = [...repacks.fixes, ...outcomes.filter((o) => o !== repacks).flatMap((o) => o.fixes)];
  const seen = new Set<string>();
  const fixes: StockCheckFix[] = [];
  for (const fix of ordered) {
    const key = `${fix.targetTable}|${fix.targetId}|${fix.field}`;
    if (seen.has(key)) continue;
    seen.add(key);
    fixes.push(fix);
  }

  const retirements = fixes.filter((fix) => fix.field === 'retire_labels').length;
  const capped =
    fixes.length - retirements > MAX_SAFE_FIXES || retirements > MAX_LABEL_RETIREMENTS;

  return {
    findings,
    fixes,
    capped,
    toApply: capped ? [] : fixes,
  };
};

export default planStockChecks;
