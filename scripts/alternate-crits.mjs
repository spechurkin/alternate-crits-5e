const MODULE_ID = "alternate-crits-5e";
const FLAG_KEY = "alternateCritical";
const ROLL_OPTION = "alternateCritical5e";
const ATTACK_PATCH_MARKER = Symbol.for(`${MODULE_ID}.getDamageConfig`);
const DAMAGE_ROLL_PATCH_MARKER = Symbol.for(`${MODULE_ID}.configureDamage`);

/**
 * Add an alternate critical formula to a weapon's base damage roll.
 *
 * The first part of the base roll is the weapon's configured damage. Remaining
 * parts are normal additions made by dnd5e, such as the ability modifier,
 * magical bonus, and actor damage bonus. The normal and replacement formulas
 * are stored on the base roll so DamageRoll can select the correct one after
 * the user chooses Normal or Critical. Other activity damage parts retain
 * dnd5e's regular critical rules.
 *
 * @param {object} rollConfig  Damage roll process configuration.
 * @param {string} formula     Alternate base critical formula.
 * @returns {boolean}          Whether a base roll was configured.
 */
export function applyAlternateCritical(rollConfig, formula) {
  formula = String(formula ?? "").trim();
  if ( !formula || !Array.isArray(rollConfig?.rolls) ) return false;

  const baseRoll = rollConfig.rolls.find(roll => roll?.base);
  if ( !baseRoll ) return false;

  baseRoll.options ??= {};
  const existingCritical = baseRoll.options.critical ?? {};
  const formulaReferences = new Set(formula.match(/@[a-z0-9_.-]+/gi) ?? []);
  const additionalParts = (baseRoll.parts ?? []).slice(1).filter(part => {
    const normalized = String(part).trim();
    if ( !normalized ) return false;
    return !normalized.startsWith("@") || !formulaReferences.has(normalized);
  });
  const bonusParts = [formula, ...additionalParts, existingCritical.bonusDamage]
    .filter(part => String(part ?? "").trim())
    .map(part => `${String(part).trim()}`);

  baseRoll.options[ROLL_OPTION] = {
    normalFormula: (baseRoll.parts ?? []).join(" + "),
    criticalFormula: bonusParts.join(" + ")
  };
  baseRoll.options.critical = {
    ...existingCritical,
    multiplier: 1,
    multiplyNumeric: false,
    powerfulCritical: false,
    bonusDamage: ""
  };
  return true;
}

/**
 * Replace the base DamageRoll formula after its normal/critical mode is known.
 * Rebuilding the terms is necessary because DiceTerm does not reliably remove
 * the original dice when altered with a zero multiplier.
 */
function patchDamageRollConfiguration() {
  const prototype = CONFIG.Dice?.DamageRoll?.prototype;
  if ( !prototype || prototype[DAMAGE_ROLL_PATCH_MARKER] ) return;

  const original = prototype.configureDamage;
  if ( typeof original !== "function" ) {
    console.error(`${MODULE_ID} | D&D5e DamageRoll#configureDamage was not found.`);
    return;
  }

  Object.defineProperty(prototype, DAMAGE_ROLL_PATCH_MARKER, { value: true });
  prototype.configureDamage = function(config={}) {
    const alternate = this.options?.[ROLL_OPTION];
    if ( alternate ) {
      const formula = this.isCritical ? alternate.criticalFormula : alternate.normalFormula;
      this.terms = new Roll(formula, this.data).terms;
      this.preprocessFormula();
    }
    return original.call(this, config);
  };
}

/** Patch the D&D5e attack activity without requiring libWrapper. */
function patchAttackDamageConfiguration() {
  const AttackActivity = CONFIG.DND5E?.activityTypes?.attack?.documentClass;
  const prototype = AttackActivity?.prototype;
  if ( !prototype || prototype[ATTACK_PATCH_MARKER] ) return;

  const original = prototype.getDamageConfig;
  if ( typeof original !== "function" ) {
    console.error(`${MODULE_ID} | D&D5e AttackActivity#getDamageConfig was not found.`);
    return;
  }

  Object.defineProperty(prototype, ATTACK_PATCH_MARKER, { value: true });
  prototype.getDamageConfig = function(config={}, options={}) {
    const rollConfig = original.call(this, config, options);
    if ( this.item?.type !== "weapon" ) return rollConfig;

    const alternate = this.item.getFlag(MODULE_ID, FLAG_KEY);
    if ( alternate?.enabled ) applyAlternateCritical(rollConfig, alternate.formula);
    return rollConfig;
  };
}

/** Apply the replacement after dnd5e 6 has finished building each roll. */
export function configureAlternateCritical6(process, roll) {
  const activity = process?.subject;
  if ( activity?.type !== "attack" || activity.item?.type !== "weapon" || !roll?.base
    || roll.options?.isCritical !== true || !Array.isArray(roll.parts) ) return;

  const alternate = activity.item.getFlag(MODULE_ID, FLAG_KEY);
  const formula = String(alternate?.formula ?? "").trim();
  if ( !alternate?.enabled || !formula ) return;

  const references = new Set(formula.match(/@[a-z0-9_.-]+/gi) ?? []);
  const additional = roll.parts.slice(1).filter(part => {
    const value = String(part).trim();
    return value && (!value.startsWith("@") || !references.has(value));
  });
  roll.parts = [formula, ...additional];
  roll.options.critical = {
    ...roll.options.critical,
    multiplier: 1,
    multiplyNumeric: false,
    powerfulCritical: false
  };
}

/** @param {object} app @param {HTMLElement|JQuery} html */
function renderWeaponField(app, html) {
  const item = app.item ?? app.document;
  if ( item?.documentName !== "Item" || item.type !== "weapon" ) return;

  const root = html instanceof HTMLElement ? html : html?.[0];
  if ( !root || root.querySelector(".alternate-crits-5e-field") ) return;

  const baseDamageInput = root.querySelector('[name^="system.damage.base."]');
  const damageFieldset = baseDamageInput?.closest("fieldset");
  if ( !damageFieldset ) return;

  const alternate = item.getFlag(MODULE_ID, FLAG_KEY) ?? {};
  const editable = Boolean(app.isEditable && app.isEditMode);
  const field = document.createElement("div");
  field.classList.add("form-group", "split-group", "alternate-crits-5e-field");

  const idPrefix = `${app.id}-${MODULE_ID}`;
  const label = document.createElement("label");
  label.htmlFor = `${idPrefix}-formula`;
  label.textContent = game.i18n.localize("ALTERNATE_CRITS_5E.AlternateCritical");

  const fields = document.createElement("div");
  fields.classList.add("form-fields");

  const enabled = document.createElement("dnd5e-checkbox");
  enabled.id = `${idPrefix}-enabled`;
  enabled.checked = alternate.enabled === true;
  enabled.disabled = !editable;
  enabled.setAttribute("aria-label", game.i18n.localize("ALTERNATE_CRITS_5E.EnableAlternateCritical"));
  enabled.dataset.tooltip = "ALTERNATE_CRITS_5E.EnableAlternateCritical";

  const formula = document.createElement("input");
  formula.type = "text";
  formula.id = `${idPrefix}-formula`;
  formula.value = alternate.formula ?? "";
  formula.placeholder = game.i18n.localize("ALTERNATE_CRITS_5E.FormulaPlaceholder");
  formula.disabled = !editable;
  formula.autocomplete = "off";
  formula.setAttribute("aria-label", label.textContent);

  enabled.addEventListener("change", async () => {
    const previous = alternate.enabled === true;
    try {
      await item.update({ [`flags.${MODULE_ID}.${FLAG_KEY}.enabled`]: enabled.checked });
    } catch (error) {
      enabled.checked = previous;
      console.error(`${MODULE_ID} | Failed to save alternate critical state.`, error);
    }
  });

  formula.addEventListener("change", async () => {
    const value = formula.value.trim();
    if ( value && !isFormulaValid(item, value) ) {
      formula.value = alternate.formula ?? "";
      ui.notifications.error(game.i18n.format("ALTERNATE_CRITS_5E.InvalidFormula", { item: item.name }));
      return;
    }
    try {
      await item.update({ [`flags.${MODULE_ID}.${FLAG_KEY}.formula`]: value });
    } catch (error) {
      formula.value = alternate.formula ?? "";
      console.error(`${MODULE_ID} | Failed to save alternate critical formula.`, error);
    }
  });

  fields.append(enabled, formula);
  field.append(label, fields);

  const typeInput = damageFieldset.querySelector('[name="system.damage.base.types"]');
  const typeField = typeInput?.closest(".form-group");
  if ( typeField ) typeField.before(field);
  else damageFieldset.append(field);
}

/** Validate using the same Roll parser available to dnd5e damage fields. */
function isFormulaValid(item, formula) {
  try {
    const RollClass = CONFIG.Dice?.DamageRoll ?? Roll;
    new RollClass(formula, item.getRollData?.() ?? {});
    return true;
  } catch (error) {
    console.warn(`${MODULE_ID} | Invalid alternate critical formula: ${formula}`, error);
    return false;
  }
}

if ( globalThis.Hooks ) {
  Hooks.once("init", () => {
    const major = Number.parseInt(game.system.version, 10);
    if ( major >= 6 ) Hooks.on("dnd5e.postBuildDamageRollConfig", configureAlternateCritical6);
    else {
      patchDamageRollConfiguration();
      patchAttackDamageConfiguration();
    }
  });
  Hooks.on("renderItemSheet5e", renderWeaponField);
  Hooks.on("renderApplicationV2", renderWeaponField);
}
