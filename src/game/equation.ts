import { maxTotal, opWeights, targetNumbers } from './difficulty.js';
import type { Rand } from './rand.js';

export type Op = '+' | '−' | '×' | '÷';
export interface Equation {
  numbers: number[];
  ops: Op[];
  answer: number;
}

const OP_ORDER: Op[] = ['+', '−', '×', '÷'];
const MAX_ATTEMPTS = 20;
/** Every number in an equation is a single digit. */
const MAX_TERM = 9;
/** × and ÷ stay inside the 12×12 times table. */
const TABLE = 12;

function range(lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let i = lo; i <= hi; i++) out.push(i);
  return out;
}

function legalOperands(op: Op, total: number, cap: number): number[] {
  switch (op) {
    case '+':
      return range(1, Math.min(MAX_TERM, cap - total));
    case '−':
      return range(1, Math.min(MAX_TERM, total));
    case '×':
      return total >= 1 && total <= TABLE ? range(2, Math.min(MAX_TERM, Math.floor(cap / total))) : [];
    case '÷':
      return total >= 2 ? range(2, Math.min(MAX_TERM, total)).filter((d) => total % d === 0 && total / d <= TABLE) : [];
  }
}

function apply(op: Op, total: number, n: number): number {
  switch (op) {
    case '+':
      return total + n;
    case '−':
      return total - n;
    case '×':
      return total * n;
    case '÷':
      return total / n;
  }
}

function attempt(target: number, round: number, rand: Rand): Equation {
  const weights = opWeights(round);
  const numbers = [Math.floor(rand() * (MAX_TERM + 1))];
  const ops: Op[] = [];
  let total = numbers[0];
  while (numbers.length < target) {
    const avail = OP_ORDER.filter((o) => weights[o] > 0);
    let chosen: Op | undefined;
    let operands: number[] = [];
    while (avail.length > 0) {
      const sum = avail.reduce((s, o) => s + weights[o], 0);
      const r = rand() * sum;
      let acc = 0;
      let idx = avail.length - 1;
      for (let i = 0; i < avail.length; i++) {
        acc += weights[avail[i]];
        if (r < acc) {
          idx = i;
          break;
        }
      }
      const list = legalOperands(avail[idx], total, maxTotal(round));
      if (list.length > 0) {
        chosen = avail[idx];
        operands = list;
        break;
      }
      avail.splice(idx, 1);
    }
    if (chosen === undefined) break;
    const n = operands[Math.floor(rand() * operands.length)];
    ops.push(chosen);
    numbers.push(n);
    total = apply(chosen, total, n);
  }
  return { numbers, ops, answer: total };
}

export function buildEquation(round: number, rand: Rand): Equation {
  const target = targetNumbers(round);
  let best: Equation | undefined;
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    const eq = attempt(target, round, rand);
    if (eq.numbers.length === target) return eq;
    if (best === undefined || eq.numbers.length > best.numbers.length) best = eq;
  }
  return best!;
}

export function equationTokens(eq: Equation): string[] {
  const out: string[] = [String(eq.numbers[0])];
  eq.ops.forEach((op, i) => out.push(op, String(eq.numbers[i + 1])));
  return out;
}

export function prefixes(eq: Equation): number[] {
  const out = [eq.numbers[0]];
  eq.ops.forEach((op, i) => out.push(apply(op, out[i], eq.numbers[i + 1])));
  return out;
}
