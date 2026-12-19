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
/** the data source's ids for the chosen buttons, and the busiest id of each (whose own list is also fetched) */
export function expandDex(net: string, keys: string[]): { ids: string[]; main: string[] } {
  const g = DEX_GROUPS[net];
  if (!g) return { ids: keys, main: keys };
  const sel = g.filter(x => keys.includes(x.k));
  return { ids: sel.flatMap(x => x.ids), main: sel.map(x => x.ids[0]) };
}
