export type PlayerIndex = 0 | 1;
export type Combatant = { player: PlayerIndex; personaId: string };
export type BattleAbility = "ability1" | "ability2" | "ultimate";

export const battleAbilities: BattleAbility[] = ["ability1", "ability2", "ultimate"];
const newKitIds = new Set(["antoine", "etiglad", "andrei", "yan", "xi", "fred", "charbel", "tom", "samuel", "paul"]);

export const hasPersonaKit = (id: string) => newKitIds.has(id);
export const opposingPlayer = (player: PlayerIndex): PlayerIndex => (player === 0 ? 1 : 0);
export const rollChance = (probability: number) => Math.random() < probability;
export const rollInteger = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));

export function createKitState(id: string) {
	return {
		credits: id === "xi" ? 10 : 0,
		resetChance: id === "fred" ? 0.2 : 0,
		costChanges: { ability1: 0, ability2: 0, ultimate: 0 },
		belowHalf: false,
		attackBonusPercent: 0,
		mentorHitTurn: 0,
		stunTurns: 0,
		gymCritPercent: 0,
		grindBonus: 0,
		healDice: 2,
		poison: null as { stacks: number; turnsRemaining: number } | null,
		tunnelTurn: 0,
		mathUses: 0,
		mushTurn: 0,
		mushMathUses: 0,
		revivalTurn: 0,
		deathReaction: false,
		cigKingUsed: false,
	};
}

export type KitState = ReturnType<typeof createKitState>;

export function effectiveCost(base: number, kit: KitState, ability: BattleAbility, turn: number, variableBet = false) {
	if (kit.mushTurn === turn) return 0;
	const minimum = variableBet ? 1 : 0;
	return Math.max(minimum, base + kit.costChanges[ability] - Number(kit.belowHalf));
}

export function revivalHp(roll: number) {
	return [0, 0, 0, 1, 100, 200][roll - 1] ?? 0;
}

export function turnAttackDamage(damage: number, bonusPercent: number) {
	return bonusPercent ? Math.round((damage * (100 + bonusPercent)) / 100) : damage;
}

// The Bestiary currently defines one Reaction, so the playtest deck uses copies of Cig.
export function createReactionDeck(capacity = 2) {
	return { remaining: 20, discards: 0, slots: Array<boolean>(capacity).fill(false), usedOnTurn: 0 };
}

export type ReactionDeck = ReturnType<typeof createReactionDeck>;
