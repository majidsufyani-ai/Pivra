import { MORE_GROUPS } from './dexgroups_more';
/**
 * The DEX filter shows, for each chain, the same exchanges in the same order as the big screeners do,
 * one button per exchange even when the data source splits it into versions (Raydium, Raydium CLMM…).
 * ic = the logo name ('' = no logo known: a lettered badge); ids = the data source's ids for that exchange (the first one is its busiest).
 * Chains not listed here fall back to the data source's own list.
 */
export interface DexGroup { k: string; n: string; ic: string; ids: string[] }
export const DEX_GROUPS: Record<string, DexGroup[]> = {
  solana: [
    { k: 'pumpswap', n: 'PumpSwap', ic: 'pumpswap', ids: ['pumpswap'] },
    { k: 'raydium', n: 'Raydium', ic: 'raydium', ids: ['raydium', 'raydium-clmm', 'raydium-launchlab'] },
    { k: 'meteora', n: 'Meteora', ic: 'meteora', ids: ['meteora', 'meteora-damm-v2', 'meteora-dlmm-pro'] },
    { k: 'orca', n: 'Orca', ic: 'orca', ids: ['orca'] },
    { k: 'pumpfun', n: 'Pump.fun', ic: 'pumpfun', ids: ['pump-fun'] },
    { k: 'pancakeswap', n: 'PancakeSwap', ic: 'pancakeswap', ids: ['pancakeswap-v3-solana'] },
    { k: 'meteoradbc', n: 'Meteora DBC', ic: 'meteoradbc', ids: ['meteora-dbc'] },
    { k: 'bags', n: 'Bags', ic: 'bags', ids: ['bags-fm'] },
    { k: 'fluxbeam', n: 'FluxBeam', ic: 'fluxbeam', ids: ['fluxbeam'] },
    { k: 'dexlab', n: 'Dexlab', ic: 'dexlab', ids: ['dexlab'] },
    { k: 'zora', n: 'Zora', ic: 'zora', ids: ['zora'] },
    { k: 'moonit', n: 'Moonit', ic: 'moonit', ids: ['moonit', 'moonshot'] },
    { k: 'printr', n: 'Printr', ic: 'printr', ids: ['printr-v2'] },
    { k: 'heaven', n: 'Heaven', ic: 'heaven', ids: ['heaven'] },
    { k: 'metadao', n: 'MetaDAO', ic: 'metadao', ids: ['metadao'] },
  ],
  robinhood: [
    { k: 'uniswap', n: 'Uniswap', ic: 'uniswap', ids: ['uniswap-v3-robinhood', 'uniswap-v4-robinhood', 'uniswap-v2-robinhood', 'uniswap-pools-trade'] },
    { k: 'aero', n: 'Aero', ic: 'aerodrome', ids: ['aero-slipstream-robinhood'] },
    { k: 'metric', n: 'Metric', ic: 'metric', ids: ['metric-robinhood'] },
    { k: 'ramses', n: 'Ramses', ic: 'ramses', ids: ['ramses-v3-robinhood', 'ramses-dlmm-robinhood', 'ramses-legacy-robinhood'] },
    { k: 'up', n: 'Up', ic: 'up', ids: ['up-v3'] },
    { k: 'alandale', n: 'Alandale', ic: 'alandale', ids: ['alandale', 'alandale-cl'] },
    { k: 'topaz', n: 'Topaz', ic: 'topaz', ids: ['topaz-robinhood'] },
    { k: 'abyss', n: 'Abyss', ic: 'abyss', ids: ['abyss'] },
    { k: 'sushiswap', n: 'SushiSwap', ic: 'sushiswap', ids: ['sushiswap-v3-robinhood', 'sushiswap-v2-robinhood'] },
    { k: 'goo', n: 'Goo Exchange', ic: '', ids: ['goo-exchange'] },
    { k: 'pancakeswap', n: 'PancakeSwap', ic: 'pancakeswap', ids: ['pancakeswap-v3-robinhood', 'pancakeswap-infinity-clmm-robinhood', 'pancakeswap-v2-robinhood'] },
    { k: 'giga', n: 'GIGA', ic: 'giga', ids: ['giga-v3', 'giga-v2'] },
    { k: 'synthra', n: 'Synthra', ic: 'synthra', ids: ['synthra-robinhood'] },
    { k: 'robinswap', n: 'RobinSwap', ic: 'robinswap', ids: ['robinswap'] },
    { k: 'parity', n: 'Parity', ic: 'parity', ids: ['parityswap'] },
    { k: 'rubicon', n: 'Rubicon', ic: 'rubicon', ids: ['rubicon-robinhood', 'rubicon-clmm-robinhood'] },
    { k: 'swaphood', n: 'SwapHood', ic: 'swaphood', ids: ['swaphood-finance-v3', 'swaphood-finance-v2'] },
  ],
};
/**
 * Other chains: the screeners' order by name. The buttons are made by matching each name with the data source's
 * own list for that chain (Uniswap V3 (Ethereum) → Uniswap); names the data source does not cover get no button.
 */
export const DEX_ORDER: Record<string, string[]> = {
  bsc: ['PancakeSwap', 'Uniswap', 'Metric', 'Flap', 'Topaz', 'Fstswap', 'Four.meme', 'THENA', 'Biswap', 'Unchain X', 'ApeSwap', 'TikTokFun', 'BabySwap', 'BabyDogeSwap', 'SquadSwap', 'Orion', 'BakerySwap', 'MDEX', 'SushiSwap', 'Nomiswap', 'KyberSwap', 'Dinosaur Eggs', 'SafeMoon Swap', 'Forest Protocol', 'Fraxswap', 'KnightSwap', 'Swych', 'AutoShark', 'Planet Finance', 'RadioShack', 'KyotoSwap', 'HyperJump', 'Qom X', 'Elk Finance', 'Mars Ecosystem', 'JSwap', 'PadSwap', 'TidalDex', 'Mochiswap', 'LFJ', 'JetSwap', 'OpenOcean', 'Coinfair', 'Cone Exchange', 'OrbitalSwap', 'SaitaSwap', 'Sphynx', 'W3Swap', 'LIF3', 'Pandora', 'Niob', 'PyreSwap', 'Annex Finance', 'Empire Dex', 'DiamondSwap', 'PYESwap', 'Baryon Swap', '9mm', 'Leonicorn', 'Omni Exchange', 'DexSwap', 'EtherVista', 'Aequinox', 'Vertek'],
  eth: ['Uniswap', 'Aero', 'Metric', 'Curve', 'SushiSwap', 'Fraxswap', 'PancakeSwap', 'Supernova', 'ShibaSwap', 'DeFi Swap', 'ToonSwap', 'Verse', 'RadioShack', 'Orion', 'Solidly', 'Rubicon', '9inch', 'SafeMoon Swap', '9mm', 'VulcanDex', 'Blueprint', 'LIF3', 'DiamondSwap', 'Nami', 'Motoswap', 'Empire Dex', 'Swapr', 'Wagmi', 'Baseline', 'PYESwap', 'STEPN', 'CommunityV3', 'Topaz', 'OKX DEX', 'Memebox', 'EtherVista', 'Balancer', 'KyberSwap', 'TempleDAO'],
  base: ['Aero', 'Uniswap', 'PancakeSwap', 'Aerodrome', 'Solidly', 'Hydrex', 'SushiSwap', 'QuickSwap', 'Nami', 'Rubicon', 'Alien Base', 'BaseSwap', 'HorizonDEX', 'Infusion', 'Topaz', 'SharkSwap', 'Treble', 'DeltaSwap', 'RocketSwap', 'Equalizer', 'DackieSwap', 'SwapBased', '9mm', 'Flap', 'Synthswap', 'iZiSwap', 'LeetSwap', 'CitadelSwap', 'DerpDEX', 'DiamondSwap', 'WindSwap', 'Robots.Farm', 'BaseX', 'CloudBase', 'Satori', 'Velocimeter', 'Throne', 'IcecreamSwap', 'CandySwap', 'BasoFinance', 'FWX', 'Omni Exchange', 'CBSWAP', 'MoonBase', 'CrescentSwap', 'LFGSwap', 'KokonutSwap', 'Memebox', 'OasisSwap', 'BasedSwap', 'DegenBrains', 'EtherVista', 'Baseline', 'BakerySwap', 'Balancer', 'Glacier'],
  arbitrum: ['Uniswap', 'Aero', 'PancakeSwap', 'SushiSwap', 'Camelot', 'KyberSwap', 'Ramses', 'Zyberswap', 'Solidly', 'DeltaSwap', 'SpartaDEX', 'Arbswap', 'Swapr', 'LFJ', 'MM Finance', 'SolidLizard', 'Chronos', 'SwapFish', 'ArbiDex', 'ApeSwap', 'MagicSwap', 'OreoSwap', 'Aegis', 'Auragi', 'SharkySwap', 'Elk Finance', 'CrescentSwap', 'Fraxswap', 'Sterling', '3xcalibur', 'MIND Games', 'AlienFi', 'SpinaqDex', 'DackieSwap', 'ArbiSwap', 'Omni Exchange', 'OasisSwap', 'DegenBrains', 'Rubicon', 'DropSwap', 'ShekelSwap', 'EtherVista', 'DexFi'],
  polygon_pos: ['Uniswap', 'QuickSwap', 'KyberSwap', 'Ramses', 'SushiSwap', 'Balancer', 'DOOAR', 'DFYN', 'ApeSwap', 'RETRO', 'Fraxswap', 'Polycat', 'VulcanDex', 'GravityFinance', 'MM Finance', 'PolyZap', 'Dystopia', 'JetSwap', 'RadioShack', 'Pearl', 'Nacho Finance', 'ComethSwap', 'DinoSwap', 'JamonSwap', 'Elk Finance', 'LIF3', 'Firebird', 'Satin', 'Algebra', 'Empire Dex', 'SafeMoon Swap', 'TetuSwap'],
  avax: ['PHARAOH', 'Uniswap', 'Blackhole', 'LFJ', 'Pangolin', 'Fraxswap', 'HurricaneSwap', 'HakuSwap', 'LydiaFinance', 'RadioShack', 'SushiSwap', 'VaporDEX', 'ArenaTrade', 'Alligator', 'Elk Finance', 'Yeti Swap', 'Swapsicle', 'AquaSpace', 'Glacier', 'PartySwap', 'KyberSwap', 'DiamondSwap', 'FWX', 'onAVAX', 'PyreSwap', 'Omni Exchange', 'Empire Dex', 'Thorus'],
  'sui-network': ['Cetus', 'Bluefin', 'Turbos Finance', 'Magma', 'Momentum', 'STEAMM', 'Aftermath', 'Full Sail', 'BlueMove', 'FlowX'],
  ton: ['STON.fi', 'DeDust', 'Uranus'],
  hyperevm: ['Project X', 'nest', 'Ramses', 'Kittenswap', 'HyperSwap', 'Hybra Finance', 'UltraSolid', 'Funnel', 'Uniswap', 'NOXA', 'Turbo', 'Laminar', 'Hypertrade', 'HyperCat', 'DystoHyperian Swap', 'DYORSwap', 'ManaSwap'],
};
/** names the data source spells differently */
const ALIAS: Record<string, string[]> = { lfj: ['traderjoe', 'lfj'], aero: ['aero', 'aeroslipstream'], turbosfinance: ['turbos', 'turbosfinance'], pharaoh: ['pharaoh'], stonfi: ['stonfi'] };
/** "Uniswap V3 (Ethereum)" → "uniswap", "Pancakeswap Infinity CLMM (BSC)" → "pancakeswap" */
const base = (n: string) => n.toLowerCase().replace(/\(.*?\)/g, ' ')
  .replace(/\b(v\d+(\.\d+)*|clmm|cl|dlmm|cpmm|amm|stable|legacy|infinity|bin|lb|pro|classic)\b/g, ' ')
  .replace(/[^a-z0-9]/g, '');
const built: Record<string, DexGroup[]> = {};
/** buttons for a chain from its screener order and the data source's own list of its exchanges */
export function buildGroups(net: string, list: { id: string; name: string }[]): DexGroup[] {
  const order = DEX_ORDER[net]; if (!order) return [];
  const left = list.map(d => ({ ...d, b: base(d.name) }));
  const out: DexGroup[] = [];
  // exact family names first, so "Aerodrome" is not taken by "Aero"
  const pass = (exact: boolean) => order.forEach(n => {
    const k = n.toLowerCase().replace(/[^a-z0-9]/g, ''), want = ALIAS[k] ?? [k];
    const hit = left.filter(d => want.some(w => exact ? d.b === w : d.b.startsWith(w)));
    if (!hit.length) return;
    for (const h of hit) left.splice(left.indexOf(h), 1);
    const g = out.find(x => x.k === k);
    if (g) g.ids.push(...hit.map(h => h.id)); else out.push({ k, n, ic: k, ids: hit.map(h => h.id) });
  });
  pass(true); pass(false);
  out.sort((a, z) => order.indexOf(a.n) - order.indexOf(z.n));
  return built[net] = out;
}
export const groupsFor = (net: string): DexGroup[] | undefined => DEX_GROUPS[net] ?? MORE_GROUPS[net] ?? built[net];
/** the data source's ids for the chosen buttons, and the busiest id of each (whose own list is also fetched) */
export function expandDex(net: string, keys: string[]): { ids: string[]; main: string[] } {
  const g = groupsFor(net);
  if (!g) return DEX_ORDER[net] ? { ids: [], main: [] } : { ids: keys, main: keys };
  const sel = g.filter(x => keys.includes(x.k));
  return { ids: sel.flatMap(x => x.ids), main: sel.map(x => x.ids[0]) };
}
/** the logo name for one of the data source's DEX ids, from the button it belongs to (Aero Slipstream (Base) → aerodrome) */
export function icFor(net: string, id?: string): string | undefined {
  if (!id) return id;
  const g = groupsFor(net)?.find(x => x.ids.includes(id));
  return g ? (g.ic || undefined) ?? id : id;
}
