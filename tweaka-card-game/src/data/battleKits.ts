export type PlayerIndex = 0 | 1;
export type Combatant = { player: PlayerIndex; personaId: string };
export type BattleAbility = "ability1" | "ability2" | "ultimate";
export type SkillSlot = BattleAbility | "passive";
export type Skill = { id: string; kind: SkillSlot };

export const battleAbilities: BattleAbility[] = ["ability1", "ability2", "ultimate"];
const newKitIds = new Set(["gabriel", "marion", "jad", "kenny", "seb", "oscar", "antoine", "etiglad", "andrei", "yan", "xi", "fred", "charbel", "tom", "samuel", "paul"]);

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
		foxUsed: false,
		eyes: 0,
		reversed: false,
		vapeTurn: 0,
		edits: {} as Partial<Record<SkillSlot, Skill | null>>,
		reflectTurn: 0,
		lureEliminations: 0,
		copiedTenacityTurn: 0,
		risingCrit: id === "seb" ? 5 : 0,
		samuraiTarget: "",
		samuraiUntil: 0,
		casinoRoll: 0,
		casinoTurn: 0,
		jackpotTurn: 0,
		gymCritPercent: 0,
		grindBonus: 0,
		healDice: 2,
		poison: null as { id: number; stacks: number; turnsRemaining: number } | null,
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

type KitOwner = { id: string; kit: KitState };

export function skillAt(card: KitOwner, kind: SkillSlot): Skill | null {
	return card.kit.edits[kind] === undefined ? { id: card.id, kind } : card.kit.edits[kind];
}

export const passiveOf = (card?: KitOwner) => card && skillAt(card, "passive")?.id;
export const hasSkill = (card: KitOwner, id: string, kind: SkillSlot) =>
	(["passive", ...battleAbilities] as const).some((slot) => {
		const skill = skillAt(card, slot);
		return skill?.id === id && skill.kind === kind;
	});

export const eyeCost = (skill: Skill) => skill.id === "gabriel" ? { ability1: 5, ability2: 0, ultimate: 20, passive: 0 }[skill.kind] : 0;

export const eyesByRarity = { common: 1, rare: 2, epic: 3, legendary: 5 } as const;


export function attackCritChance(kit: KitState, basePercent = 0) {
	const chance = basePercent + kit.gymCritPercent + kit.risingCrit;
	return Math.min(100, kit.risingCrit > 0 && kit.deathReaction ? chance * 2 : chance);
}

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
	return { rarity: "common" as keyof typeof eyesByRarity, remaining: 20, discards: 0, slots: Array<boolean>(capacity).fill(false), usedOnTurn: 0 };
}

export type ReactionDeck = ReturnType<typeof createReactionDeck>;
