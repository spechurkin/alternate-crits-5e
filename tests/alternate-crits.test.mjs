import { test } from "node:test";
import assert from "node:assert/strict";
import { applyAlternateCritical, configureAlternateCritical6 } from "../scripts/alternate-crits.mjs";

function context({ enabled=true, formula="2d8 + @mod", type="weapon", activityType="attack" }={}) {
  return { subject: { type: activityType, item: { type, getFlag: () => ({ enabled, formula }) } } };
}

function base(isCritical=true) {
  return {
    base: true,
    parts: ["1d8", "@mod", "@magicalBonus", "@ruleBonus", "@situational"],
    options: { isCritical, critical: { bonusDamage: "1d4", bonusDice: 1 } }
  };
}

test("6.x replaces only the base critical formula and retains later bonuses", () => {
  const roll = base();
  configureAlternateCritical6(context(), roll);
  assert.deepEqual(roll.parts, ["2d8 + @mod", "@magicalBonus", "@ruleBonus", "@situational"]);
  assert.deepEqual(roll.options.critical, {
    bonusDamage: "1d4", bonusDice: 1, multiplier: 1, multiplyNumeric: false, powerfulCritical: false
  });
});

test("6.x leaves normal rolls, other damage, disabled formulas and non-weapon attacks unchanged", () => {
  const cases = [
    [context(), base(false)],
    [context(), { ...base(), base: false }],
    [context({ enabled: false }), base()],
    [context({ formula: "  " }), base()],
    [context({ type: "spell" }), base()],
    [context({ activityType: "damage" }), base()]
  ];
  for ( const [process, roll] of cases ) {
    const before = structuredClone(roll);
    configureAlternateCritical6(process, roll);
    assert.deepEqual(roll, before);
  }
});

test("5.x retains its existing configuration behavior", () => {
  const roll = base();
  assert.equal(applyAlternateCritical({ rolls: [roll] }, "2d8 + @mod"), true);
  assert.equal(roll.options.alternateCritical5e.normalFormula, "1d8 + @mod + @magicalBonus + @ruleBonus + @situational");
  assert.equal(roll.options.alternateCritical5e.criticalFormula, "2d8 + @mod + @magicalBonus + @ruleBonus + @situational + 1d4");
});
