import { catalog } from "./catalog";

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
		jackpotUntilPhase: 0,
		gymCritPercent: 0,
		grindBonus: 0,
		healDice: 2,
		poison: null as { id: number; stacks: number; turnsRemaining: number } | null,
		tunnelTurn: 0,
		mathUses: 0,
		mushTurn: 0,
		mushMathUses: 0,
	mushCheersUsed: false,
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

export const eyesByRarity = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 } as const;


export function cheersSpent(kit: KitState, skill: Skill, turn: number) {
	return skill.id === "samuel" && skill.kind === "ability2" && kit.mushTurn === turn && kit.mushCheersUsed;
}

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

export type ReactionCard = (typeof catalog.reactions)[number];

// Pick the tier first. Adding another card does not change that tier's odds.
export const reactionPools = [
	{ rarity: 1, weight: 50 },
	{ rarity: 2, weight: 25 },
	{ rarity: 3, weight: 15 },
	{ rarity: 4, weight: 9 },
	{ rarity: 5, weight: 1 },
].map((pool) => ({ ...pool, cards: catalog.reactions.filter((card) => card.rarity === pool.rarity) }));

export function rollReaction(): ReactionCard {
	let ticket = rollInteger(1, 100);
	for (const { cards, weight } of reactionPools) {
		if (ticket <= weight) return cards[rollInteger(0, cards.length - 1)];
		ticket -= weight;
	}
	throw new Error("Reaction odds must total 100%");
}

export function createReactionDeck(capacity = 2) {
	return { remaining: 20, discards: 0, slots: Array<ReactionCard | null>(capacity).fill(null) };
}

export type ReactionDeck = ReturnType<typeof createReactionDeck>;

export function drawReactions(deck: ReactionDeck, count: number, store = true) {
	const slots = [...deck.slots];
	const cards: ReactionCard[] = [];
	let { remaining, discards } = deck;
	for (let i = 0; i < count; i++) {
		const index = slots.indexOf(null);
		if (store && index < 0) break;
		if (!remaining) {
			remaining = discards;
			discards = 0;
		}
		if (!remaining) break;
		const card = rollReaction();
		cards.push(card);
		remaining--;
		if (store) slots[index] = card;
		else discards++;
	}
	return { deck: { remaining, discards, slots }, cards };
}

export function discardReaction(deck: ReactionDeck, slot: number) {
	const slots = [...deck.slots];
	slots[slot] = null;
	return { ...deck, slots, discards: deck.discards + 1 };
}
