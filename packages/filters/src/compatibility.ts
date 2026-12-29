import {
  AdblockSyntax,
  CosmeticRuleType,
  defaultParserOptions,
  GenericPlatform,
  modifiersCompatibilityTable,
  NetworkRuleType,
  RuleParser,
} from '@adguard/agtree';

const options = { ...defaultParserOptions, ignoreComments: true, includeRaws: false, isLocIncluded: false };
const platforms = { adguard: GenericPlatform.AdgAny, ubo: GenericPlatform.UboAny };

export function checkCompatibility(line: string, target: 'adguard' | 'ubo' | 'wblock'): void {
  const rule = RuleParser.parse(line, options);
  if (rule.type === NetworkRuleType.NetworkRule && rule.modifiers) {
    for (const modifier of rule.modifiers.children) {
      const name = modifier.name.value.toLowerCase();
      // wBlock has its own compiler, not AdGuard's Safari engine. Safari cannot filter by app.
      const unsupported =
        target === 'wblock'
          ? name === 'app'
          : modifiersCompatibilityTable.existsAny(name) && !modifiersCompatibilityTable.exists(name, platforms[target]);
      if (unsupported) throw new Error(`${target} does not support the $${name} modifier`);
    }
  }

  if (rule.type === CosmeticRuleType.HtmlFilteringRule && target === 'wblock') {
    throw new Error('wblock does not support HTML filtering on Safari');
  }
  if (
    rule.type === CosmeticRuleType.ScriptletInjectionRule ||
    rule.type === CosmeticRuleType.JsInjectionRule ||
    rule.type === CosmeticRuleType.HtmlFilteringRule
  ) {
    if (
      (target === 'ubo' && rule.syntax === AdblockSyntax.Adg) ||
      (target === 'adguard' && rule.syntax === AdblockSyntax.Ubo)
    ) {
      throw new Error(`${target} does not support ${rule.syntax} ${rule.type} syntax`);
    }
  }
}
