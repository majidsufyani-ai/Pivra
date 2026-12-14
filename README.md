# Pivra

Fast crypto charting built on Pivra's own chart engine (TypeScript + Canvas).

- `src/engine.ts` — chart engine: candles, volume, price/time axes, pan with inertia, pinch and wheel zoom, axis scaling, crosshair, live updates
- `src/app.ts` — app shell: Binance market data, symbol search, timeframes, legend
- `docs/index.html` — built single-file app, served by GitHub Pages

Build: `npm install && npm run build`
