import type { PolicyKind } from '../../domain/src/index.ts'

/** SCN-01, 穏やかな物価高と成長鈍化. Display units are indexes, percentage points and months. */
export const scenario = {
  id: 'SCN-01', gdp: 100, outputGap: -1.2, inflation: 3.6, unemployment: 5.6,
  rate: 2.5, tax: 10, tariff: 5, reserves: 6.5, debt: 80, trust: 55,
  politicalCapital: 60, capacity: 70, effectiveDebtRate: 2,
} as const

/** Balanced calibration. Coefficients multiply changes expressed in percentage points. */
export const model = {
  potentialGrowth: 1.8, inflationTarget: 2, naturalUnemployment: 5,
  shares: { consumption: 0.60, investment: 0.18, government: 0.20, exports: 0.25, imports: 0.23 },
  monetary: { passThrough: 0.80, consumptionSensitivity: 0.65, investmentSensitivity: 2.2,
    demandStart: 2, demandPeak: 18, demandEnd: 43, fxSensitivity: 1.0, fxPeak: 3, fxEnd: 24 },
  prices: { demandSensitivity: 0.36, demandPricePersistence: 0.97, fxImportPass: 0.65, fxCpiPass: 0.15,
    fxLagMonths: 6, vatPass: 0.70, taxableShare: 0.65, upstreamCpiWeight: 0.22 },
  publicInvestment: { demandEffect: 0.40, supplyEffect: 1, supplyStart: 12, supplyFull: 48,
    constructionPeak: 10, constructionEnd: 24, capacityCost: 8, overrunCost: 1.20 },
  tariff: { pricePass: 0.85, volumeElasticity: -1, substitution: 0.20, downstreamCost: 0.30, targetedShare: 0.20 },
  intervention: { fxEffect: 1.50, immediateShare: 0.70, halfLife: 3, repeatPenalty: 0.10 },
  labor: { okun: 0.50, delayWeights: [1,1,2,3,4,3,2], adjustment: 0.75 },
  fiscal: { debtRepricing: 0.015, primaryDeficit: 1, vatBaseShare: 0.46 },
  resources: { monthlyCapital: 0.5, monthlyCapacity: 0.4 },
  external: { demandPersistence: 0.80, exchangePersistence: 0.90, resourcePersistence: 0.85,
    demandVolatility: 0.23, exchangeVolatility: 0.42, resourceVolatility: 0.33 },
} as const

export const policyRules: Record<PolicyKind, {limit: number; cost: number; unit: number}> = {
  rate: { limit: 2, cost: 3, unit: 0.5 },
  tax: { limit: 5, cost: 5, unit: 1 },
  investment: { limit: 3, cost: 4, unit: 1 },
  tariff: { limit: 20, cost: 4, unit: 5 },
  fx: { limit: 3, cost: 3, unit: 0.5 },
}
