import type { EasingSpec } from "./ast.js";

/** Evaluate a named curve or closed-form spring at normalized progress. */
export function evaluateEasing(easing: EasingSpec, progress: number, _durationSeconds = 1): number {
  const t = Math.min(1, Math.max(0, progress));
  if (easing.type === "spring") {
    const naturalFrequency = Math.sqrt(easing.stiffness);
    const dampingRatio = easing.damping / (2 * naturalFrequency);
    const slowDecayRate =
      dampingRatio <= 1
        ? dampingRatio * naturalFrequency
        : naturalFrequency * (dampingRatio - Math.sqrt(dampingRatio * dampingRatio - 1));
    const settleDuration = 12 / slowDecayRate;
    return evaluateSpring(easing.stiffness, easing.damping, t * settleDuration);
  }
  if (t === 0 || t === 1) return t;
  switch (easing.name) {
    case "linear":
      return t;
    case "inQuad":
      return t * t;
    case "outQuad":
      return 1 - (1 - t) * (1 - t);
    case "inOutQuad":
      return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    case "inCubic":
      return t * t * t;
    case "outCubic":
      return 1 - Math.pow(1 - t, 3);
    case "inOutCubic":
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case "inQuart":
      return t * t * t * t;
    case "outQuart":
      return 1 - Math.pow(1 - t, 4);
    case "inOutQuart":
      return t < 0.5 ? 8 * Math.pow(t, 4) : 1 - Math.pow(-2 * t + 2, 4) / 2;
    case "inExpo":
      return t === 0 ? 0 : Math.pow(2, 10 * t - 10);
    case "outExpo":
      return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
    case "inOutExpo":
      if (t === 0 || t === 1) return t;
      return t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2;
    case "inBack": {
      const c = 1.70158;
      return (c + 1) * t * t * t - c * t * t;
    }
    case "outBack": {
      const c = 1.70158;
      return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
    }
    case "inOutBack": {
      const c = 1.70158 * 1.525;
      return t < 0.5
        ? (Math.pow(2 * t, 2) * ((c + 1) * 2 * t - c)) / 2
        : (Math.pow(2 * t - 2, 2) * ((c + 1) * (t * 2 - 2) + c) + 2) / 2;
    }
    default:
      throw new RangeError(`Unsupported easing "${easing.name}".`);
  }
}

function evaluateSpring(stiffness: number, damping: number, timeSeconds: number): number {
  if (timeSeconds === 0) return 0;
  const naturalFrequency = Math.sqrt(stiffness);
  const dampingRatio = damping / (2 * naturalFrequency);
  if (dampingRatio < 1) {
    const dampedFrequency = naturalFrequency * Math.sqrt(1 - dampingRatio * dampingRatio);
    const decay = Math.exp(-dampingRatio * naturalFrequency * timeSeconds);
    const oscillation =
      Math.cos(dampedFrequency * timeSeconds) +
      (dampingRatio * naturalFrequency * Math.sin(dampedFrequency * timeSeconds)) / dampedFrequency;
    return 1 - decay * oscillation;
  }
  if (dampingRatio === 1) {
    return 1 - (1 + naturalFrequency * timeSeconds) * Math.exp(-naturalFrequency * timeSeconds);
  }
  const root = Math.sqrt(dampingRatio * dampingRatio - 1);
  const firstRate = -naturalFrequency * (dampingRatio - root);
  const secondRate = -naturalFrequency * (dampingRatio + root);
  const denominator = firstRate - secondRate;
  const firstCoefficient = secondRate / denominator;
  const secondCoefficient = -firstRate / denominator;
  return (
    1 +
    firstCoefficient * Math.exp(firstRate * timeSeconds) +
    secondCoefficient * Math.exp(secondRate * timeSeconds)
  );
}
