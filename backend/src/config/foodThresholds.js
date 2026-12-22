/**
 * Safe storage temperature thresholds (in °C) and baseline shelf-life hours
 * used for temperature excursion checks and fallback freshness estimation.
 */
const FOOD_THRESHOLDS = {
  leafy_greens: {
    label: 'Leafy Greens',
    minTempC: 0,
    maxTempC: 4,
    idealTempC: 2,
    idealHumidityPct: 95,
    baseShelfLifeHours: 168
  },
  berries: {
    label: 'Berries',
    minTempC: 0,
    maxTempC: 3,
    idealTempC: 1.5,
    idealHumidityPct: 92,
    baseShelfLifeHours: 120
  },
  fish_seafood: {
    label: 'Fish & Seafood',
    minTempC: -1,
    maxTempC: 2,
    idealTempC: 0.5,
    idealHumidityPct: 90,
    baseShelfLifeHours: 96
  },
  poultry_meat: {
    label: 'Poultry & Meat',
    minTempC: 0,
    maxTempC: 4,
    idealTempC: 2,
    idealHumidityPct: 88,
    baseShelfLifeHours: 120
  },
  milk_dairy: {
    label: 'Milk & Dairy',
    minTempC: 1,
    maxTempC: 4,
    idealTempC: 2.5,
    idealHumidityPct: 80,
    baseShelfLifeHours: 240
  },
  tomatoes: {
    label: 'Tomatoes',
    minTempC: 10,
    maxTempC: 15,
    idealTempC: 12.5,
    idealHumidityPct: 88,
    baseShelfLifeHours: 336
  },
  bananas: {
    label: 'Bananas',
    minTempC: 13,
    maxTempC: 15,
    idealTempC: 14,
    idealHumidityPct: 90,
    baseShelfLifeHours: 336
  },
  apples: {
    label: 'Apples',
    minTempC: 0,
    maxTempC: 4,
    idealTempC: 2,
    idealHumidityPct: 90,
    baseShelfLifeHours: 1080
  },
  potatoes: {
    label: 'Potatoes',
    minTempC: 4,
    maxTempC: 10,
    idealTempC: 7,
    idealHumidityPct: 90,
    baseShelfLifeHours: 1440
  },
  rice_grains: {
    label: 'Rice & Dry Grains',
    minTempC: 10,
    maxTempC: 25,
    idealTempC: 18,
    idealHumidityPct: 60,
    baseShelfLifeHours: 4320
  }
};

const FOOD_ALIASES = {
  leafy: 'leafy_greens',
  greens: 'leafy_greens',
  spinach: 'leafy_greens',
  lettuce: 'leafy_greens',
  berry: 'berries',
  strawberry: 'berries',
  strawberries: 'berries',
  fish: 'fish_seafood',
  seafood: 'fish_seafood',
  meat: 'poultry_meat',
  poultry: 'poultry_meat',
  chicken: 'poultry_meat',
  beef: 'poultry_meat',
  milk: 'milk_dairy',
  dairy: 'milk_dairy',
  cheese: 'milk_dairy',
  yogurt: 'milk_dairy',
  tomato: 'tomatoes',
  tomatoes: 'tomatoes',
  banana: 'bananas',
  bananas: 'bananas',
  apple: 'apples',
  apples: 'apples',
  potato: 'potatoes',
  potatoes: 'potatoes',
  rice: 'rice_grains',
  grain: 'rice_grains',
  grains: 'rice_grains'
};

const DEFAULT_THRESHOLD = {
  label: 'General Perishable Food',
  minTempC: 2,
  maxTempC: 8,
  idealTempC: 4,
  idealHumidityPct: 85,
  baseShelfLifeHours: 168
};

function normalizeFoodType(foodType) {
  if (!foodType) return 'general_perishable';
  const cleaned = String(foodType)
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  if (FOOD_THRESHOLDS[cleaned]) return cleaned;
  if (FOOD_ALIASES[cleaned]) return FOOD_ALIASES[cleaned];

  for (const [alias, canonical] of Object.entries(FOOD_ALIASES)) {
    if (cleaned.includes(alias)) return canonical;
  }

  return cleaned;
}

function getFoodThreshold(foodType) {
  const normalized = normalizeFoodType(foodType);
  return {
    foodType: normalized,
    ...(FOOD_THRESHOLDS[normalized] || DEFAULT_THRESHOLD)
  };
}

function isTemperatureSafe(foodType, temperatureC) {
  const threshold = getFoodThreshold(foodType);
  const temp = Number(temperatureC);
  const withinRange = temp >= threshold.minTempC && temp <= threshold.maxTempC;
  const deviationC =
    temp < threshold.minTempC
      ? Number((threshold.minTempC - temp).toFixed(2))
      : temp > threshold.maxTempC
        ? Number((temp - threshold.maxTempC).toFixed(2))
        : 0;

  return {
    withinRange,
    deviationC,
    threshold
  };
}

module.exports = {
  FOOD_THRESHOLDS,
  DEFAULT_THRESHOLD,
  normalizeFoodType,
  getFoodThreshold,
  isTemperatureSafe
};
