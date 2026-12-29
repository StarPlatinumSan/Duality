import { useCallback, useEffect, useEffectEvent, useId, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import "./App.css";
import { contentByLanguage, type BestiarySection, type GameContent, type Language, type Persona, type PersonaAbility, type RuleCard, type SynergyTone, type View } from "./data/content";
import CombatImpactLayer, { type CombatImpact } from "./components/CombatImpactLayer";
import DiceRollOverlay, { type DiceRollResult } from "./components/DiceRollOverlay";
import RangeChoiceDialog from "./components/RangeChoiceDialog";
import { catalog } from "./data/catalog";
import BestiaryCards from "./components/BestiaryCards";
import {
	battleAbilities,
	attackCritChance,
	cheersSpent,
	createKitState,
	createReactionDeck,
	drawReactions,
	discardReaction,
	type ReactionCard,
	effectiveCost,
	hasPersonaKit,
	skillAt, passiveOf, hasSkill, eyeCost, eyesByRarity, type Skill, type SkillSlot,
	opposingPlayer as opponentOf,
	revivalHp,
	rollChance,
	rollInteger,
	turnAttackDamage,
	type BattleAbility,
	type Combatant,
	type KitState,
	type PlayerIndex,
	type ReactionDeck,
} from "./data/battleKits";
import hitSoundUrl from "./audio/hit.mp3";
import popSoundUrl from "./audio/pop.mp3";
import backgroundMusic from "./music/veritas.mp3";

const HIT_SOUND_VOLUME = 0.32;
const POP_SOUND_VOLUME = 0.2;

type MusicControlProps = {
	musicMuted: boolean;
	onMusicToggle: () => void;
};

function formatName(template: string, name: string) {
	return template.replace("{name}", name);
}

type DiceTooltipPosition = {
	container: HTMLElement;
	top: number;
	left: number;
	maxWidth: number;
	placement: "above" | "below";
};

function DiceNotation({ count, content }: { count: string; content: GameContent }) {
	const triggerRef = useRef<HTMLSpanElement>(null);
	const tooltipId = useId();
	const [isOpen, setIsOpen] = useState(false);
	const [position, setPosition] = useState<DiceTooltipPosition | null>(null);
	const notation = content.ui.diceNotation.replace("{count}", count);
	const explanation = content.ui.diceExplanation.replace("{count}", count);

	const updatePosition = useCallback(() => {
		const trigger = triggerRef.current;
		if (!trigger) return;

		const rect = trigger.getBoundingClientRect();
		const viewportPadding = 12;
		const maxWidth = Math.min(272, window.innerWidth - viewportPadding * 2);
		const halfWidth = maxWidth / 2;
		const left = Math.min(Math.max(rect.left + rect.width / 2, viewportPadding + halfWidth), window.innerWidth - viewportPadding - halfWidth);
		const placement = rect.top > 110 ? "above" : "below";
		const top = placement === "above" ? rect.top - 8 : rect.bottom + 8;

		setPosition({ top, left, maxWidth, placement, container: trigger.closest("dialog") ?? document.body });
	}, []);

	useEffect(() => {
		if (!isOpen) return;

		const closeWhenClickingAway = (event: PointerEvent) => {
			if (!triggerRef.current?.contains(event.target as Node)) setIsOpen(false);
		};

		updatePosition();
		window.addEventListener("resize", updatePosition);
		window.addEventListener("scroll", updatePosition, true);
		document.addEventListener("pointerdown", closeWhenClickingAway, true);

		return () => {
			window.removeEventListener("resize", updatePosition);
			window.removeEventListener("scroll", updatePosition, true);
			document.removeEventListener("pointerdown", closeWhenClickingAway, true);
		};
	}, [isOpen, updatePosition]);

	const showTooltip = () => {
		updatePosition();
		setIsOpen(true);
	};

	return (
		<>
			<span
				ref={triggerRef}
				className="dice-notation"
				tabIndex={0}
				aria-describedby={isOpen ? tooltipId : undefined}
				onMouseEnter={showTooltip}
				onMouseLeave={() => setIsOpen(false)}
				onFocus={showTooltip}
				onBlur={() => setIsOpen(false)}
				onPointerDown={(event) => {
					if (event.pointerType !== "mouse") {
						updatePosition();
						setIsOpen((current) => !current);
					}
				}}
			>
				{notation}
			</span>

			{isOpen &&
				position &&
				createPortal(
					<span id={tooltipId} className={`dice-tooltip is-${position.placement}`} style={{ top: position.top, left: position.left, maxWidth: position.maxWidth }} role="tooltip">
						{explanation}
					</span>,
					position.container,
				)}
		</>
	);
}

function DiceText({ text, content }: { text: string; content: GameContent }) {
	const matches = [...text.matchAll(/(\d+)\s*d6/gi)];
	if (matches.length === 0) return text;

	const parts: ReactNode[] = [];
	let currentIndex = 0;

	for (const match of matches) {
		const matchIndex = match.index ?? currentIndex;
		const count = match[1];

		if (matchIndex > currentIndex) parts.push(text.slice(currentIndex, matchIndex));

		parts.push(<DiceNotation count={count} content={content} key={`${matchIndex}-${match[0]}`} />);

		currentIndex = matchIndex + match[0].length;
	}

	if (currentIndex < text.length) parts.push(text.slice(currentIndex));

	return <>{parts}</>;
}

function AbilityDescription({ ability, content }: { ability: PersonaAbility; content: GameContent }) {
	return (
		<div className="persona-ability-copy">
			{ability.blocks.map((block, index) => (
				<div className={`persona-ability-block${block.italic ? " is-italic" : ""}`} key={`${ability.kind}-${index}`}>
					{block.label && (
						<strong>
							<DiceText text={block.label} content={content} />
						</strong>
					)}
					{block.text && (
						<p>
							<DiceText text={block.text} content={content} />
						</p>
					)}
					{block.items && (
						<ul>
							{block.items.map((item) => (
								<li key={item}>
									<DiceText text={item} content={content} />
								</li>
							))}
						</ul>
					)}
				</div>
			))}
		</div>
	);
}

function ultimateAftermath(persona: Persona, content: GameContent) {
	const template = persona.becomesInert === false ? content.ui.staysActive : content.ui.becomesInert;
	return persona.ultimateAftermath ?? formatName(template, persona.name.toLocaleUpperCase(content.language === "fr" ? "fr-FR" : "en-US"));
}

function UltimateConfirmation({ persona, content, onConfirm, onReturn }: { persona: Persona; content: GameContent; onConfirm: () => void; onReturn: () => void }) {
	const dialogRef = useRef<HTMLDialogElement>(null);
	const returnRef = useRef<HTMLButtonElement>(null);
	const ultimate = persona.abilities.find((ability) => ability.kind === "ultimate");
	const hasLiveEffect = hasPersonaKit(persona.id) || ["jesus", "victor"].includes(persona.id);

	useEffect(() => {
		const dialog = dialogRef.current;
		if (!dialog) return;
		dialog.showModal();
		returnRef.current?.focus({ preventScroll: true });
		return () => dialog.close();
	}, []);

	return (
		<dialog
			ref={dialogRef}
			className="battle-ultimate-backdrop"
			aria-labelledby="battle-ultimate-title"
			aria-describedby="battle-ultimate-description"
			onCancel={onReturn}
			onClick={(event) => {
				if (event.target === event.currentTarget) onReturn();
			}}
		>
			<section className="battle-ultimate-panel battle-ultimate-confirmation">
				<header>
					<span className="battle-ultimate-kicker">
						{persona.name} · {content.playtest.ultimate}
					</span>
					<h2 id="battle-ultimate-title">{ultimate?.name ?? content.playtest.ultimate}</h2>
				</header>
				<div id="battle-ultimate-description">
					{ultimate && <AbilityDescription ability={ultimate} content={content} />}
					<div className="battle-ultimate-outcome">
						<strong>{hasLiveEffect ? ultimateAftermath(persona, content) : content.playtest.playtestEffect}</strong>
						{!hasLiveEffect && <p>{content.playtest.ultimateHint}</p>}
						{persona.id !== "paul" && <p>{content.playtest.inertExplanation}</p>}
					</div>
				</div>
				<div className="battle-ultimate-actions">
					<button className="confirm" type="button" onClick={onConfirm}>
						{content.playtest.confirm}
					</button>
					<button ref={returnRef} type="button" onClick={onReturn}>
						{content.ui.return}
					</button>
				</div>
			</section>
		</dialog>
	);
}

function safelyPlay(audio: HTMLAudioElement) {
	void audio.play().catch(() => undefined);
}

function findImpactOffset(buffer: AudioBuffer) {
	const audibleThreshold = 0.012;
	const safetyLeadSamples = Math.round(buffer.sampleRate * 0.004);
	let firstAudibleSample = 0;

	search: for (let sample = 0; sample < buffer.length; sample += 1) {
		for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
			if (Math.abs(buffer.getChannelData(channel)[sample]) >= audibleThreshold) {
				firstAudibleSample = sample;
				break search;
			}
		}
	}

	return Math.max(0, firstAudibleSample - safetyLeadSamples) / buffer.sampleRate;
}

function LanguageToggle({ language, onChange, ariaLabel, className = "" }: { language: Language; onChange: (language: Language) => void; ariaLabel: string; className?: string }) {
	return (
		<div className={`language-toggle${className ? ` ${className}` : ""}`} role="group" aria-label={ariaLabel}>
			<button type="button" className={language === "en" ? "active" : ""} aria-pressed={language === "en"} onClick={() => onChange("en")}>
				EN
			</button>
			<button type="button" className={language === "fr" ? "active" : ""} aria-pressed={language === "fr"} onClick={() => onChange("fr")}>
				FR
			</button>
		</div>
	);
}

function MusicToggle({ muted, onToggle, content }: { muted: boolean; onToggle: () => void; content: GameContent }) {
	const label = muted ? content.ui.unmuteMusic : content.ui.muteMusic;

	return (
		<button className={`music-toggle${muted ? " is-muted" : ""}`} type="button" aria-label={label} aria-pressed={muted} title={label} onClick={onToggle}>
			<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
				<path className="music-speaker" d="M4 9h4l5-4v14l-5-4H4V9Z" />
				{muted ? <path className="music-state" d="m17 8 5 4-5 4Z" /> : <path className="music-state" d="M17 8v8m4-8v8" />}
			</svg>
		</button>
	);
}

function ScreenHeader({
	onMenu,
	content,
	language,
	onLanguageChange,
	musicMuted,
	onMusicToggle,
	collapsible = false,
	extraAction,
	centerContent,
	menuOpen: controlledMenuOpen,
	onMenuOpenChange,
}: {
	onMenu: () => void;
	content: GameContent;
	language: Language;
	onLanguageChange: (language: Language) => void;
	collapsible?: boolean;
	extraAction?: { label: string; onClick: () => void };
	centerContent?: ReactNode;
	menuOpen?: boolean;
	onMenuOpenChange?: (open: boolean) => void;
} & MusicControlProps) {
	const [internalMenuOpen, setInternalMenuOpen] = useState(false);
	const menuOpen = controlledMenuOpen ?? internalMenuOpen;
	const setMenuOpen = useCallback((open: boolean) => {
		if (controlledMenuOpen === undefined) setInternalMenuOpen(open);
		onMenuOpenChange?.(open);
	}, [controlledMenuOpen, onMenuOpenChange]);
	const menuId = useId();

	useEffect(() => {
		if (!menuOpen) return;
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key === "Escape") setMenuOpen(false);
		};
		window.addEventListener("keydown", closeOnEscape);
		return () => window.removeEventListener("keydown", closeOnEscape);
	}, [menuOpen, setMenuOpen]);

	return (
		<header className={`screen-header${collapsible ? " is-collapsible" : ""}${menuOpen ? " is-menu-open" : ""}`}>
			<button className="header-wordmark" type="button" onClick={onMenu}>
				Duality
			</button>
			{centerContent && <div className="screen-header-center">{centerContent}</div>}
			{collapsible && <button className="settings-menu-scrim" type="button" tabIndex={menuOpen ? 0 : -1} aria-label={content.ui.closeSettings} onClick={() => setMenuOpen(false)} />}
			<div className="screen-header-actions" id={menuId} aria-label={collapsible ? content.ui.settings : undefined}>
				<MusicToggle muted={musicMuted} onToggle={onMusicToggle} content={content} />
				<LanguageToggle
					language={language}
					onChange={(nextLanguage) => {
						onLanguageChange(nextLanguage);
						if (collapsible) setMenuOpen(false);
					}}
					ariaLabel={content.ui.languageAria}
				/>
				{collapsible && (
					<button className="battle-header-menu-toggle" type="button" aria-label={menuOpen ? content.ui.closeSettings : content.ui.openSettings} aria-expanded={menuOpen} aria-controls={`${menuId}-links`} onClick={() => setMenuOpen(!menuOpen)}>
						<svg viewBox="0 0 24 24" aria-hidden="true">
							<path d="M4 6h16M4 12h16M4 18h16" />
						</svg>
					</button>
				)}
				<div className="screen-header-links" id={`${menuId}-links`}>
					<button className="menu-return" type="button" onClick={onMenu}>
						{content.ui.return}
					</button>
					{extraAction && (
						<button
							className="header-extra-action"
							type="button"
							onClick={() => {
								setMenuOpen(false);
								extraAction.onClick();
							}}
						>
							{extraAction.label}
						</button>
					)}
				</div>
			</div>
		</header>
	);
}

function MainMenu({ onSelect, content, language, onLanguageChange, musicMuted, onMusicToggle }: { onSelect: (view: View) => void; content: GameContent; language: Language; onLanguageChange: (language: Language) => void } & MusicControlProps) {
	const [leavingTo, setLeavingTo] = useState<View | null>(null);
	const menuItems: { view: Exclude<View, "menu">; label: string; subtitle: string }[] = [
		{ view: "play", label: content.menu.play, subtitle: content.menu.playSubtitle },
		{ view: "rules", label: content.menu.rules, subtitle: content.menu.rulesSubtitle },
		{ view: "bestiary", label: content.menu.bestiary, subtitle: content.menu.bestiarySubtitle },
		{ view: "credits", label: content.menu.credits, subtitle: content.menu.creditsSubtitle },
	];

	const selectView = (nextView: View) => {
		if (leavingTo) return;

		setLeavingTo(nextView);
		const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

		window.setTimeout(() => onSelect(nextView), reduceMotion ? 0 : 460);
	};

	return (
		<main className={`main-menu screen-enter${leavingTo ? " menu-leaving" : ""}`} aria-busy={Boolean(leavingTo)}>
			<div className="menu-top-controls">
				<MusicToggle muted={musicMuted} onToggle={onMusicToggle} content={content} />
				<LanguageToggle language={language} onChange={onLanguageChange} ariaLabel={content.ui.languageAria} />
			</div>

			<div className="title-stage" aria-labelledby="game-title">
				<span className="title-needle" aria-hidden="true" />
				<h1 id="game-title">Duality</h1>
			</div>

			<nav className="main-actions" aria-label={content.ui.mainMenuAria}>
				{menuItems.map((item) => (
					<button type="button" className={leavingTo === item.view ? "is-selected" : leavingTo ? "is-dimmed" : ""} disabled={Boolean(leavingTo)} onClick={() => selectView(item.view)} key={item.view}>
						<span className="menu-action-copy">
							<strong>{item.label}</strong>
							<small>{item.subtitle}</small>
						</span>
					</button>
				))}
			</nav>
		</main>
	);
}

type PlayPhase = "setup" | "battle";
type SelectedTeam = [string | null, string | null];
type SelectedTeams = [SelectedTeam, SelectedTeam];
type BurnStack = { id: number; count: number; turnsRemaining: number };
type BattlePersona = { id: string; currentHp: number; maxHp: number; damageTrailHp: number; hitFlash: number; inert: boolean; burns: BurnStack[]; kit: KitState };

const getBurnCount = (persona: BattlePersona) => persona.burns.reduce((total, stack) => total + stack.count, 0);

function DamageStatuses({ card, burnsLabel }: { card: BattlePersona; burnsLabel: string }) {
	const poison = card.kit.poison;
	if (!card.burns.length && !poison) return null;

	const burnCount = getBurnCount(card);
	const burnLabel = `${burnCount} ${burnsLabel}`;
	const poisonLabel = poison ? `Poison · ${poison.stacks} × ${poison.turnsRemaining}` : undefined;
	return (
		<span className="battle-damage-statuses">
			{burnCount > 0 && (
				<span className="battle-burn-status" style={{ order: card.burns[0].id }} title={burnLabel} aria-label={burnLabel}>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path d="M13.2 2.5c.6 3.4-1.8 4.7-1.8 7.1 0 1.2.8 2 1.8 2.7-.1-1.9 1.2-3.1 2.7-4.2 2.1 2.2 3.4 4.6 3.4 7.1 0 4-3.1 6.8-7.3 6.8s-7.3-2.8-7.3-6.8c0-3.4 2.2-6.3 5.5-9.1-.1 2.1.7 3.4 1.8 4.2.7-2.6 2.3-4.5 1.2-7.8Z" />
					</svg>
					<b>{burnCount}</b>
				</span>
			)}
			{poison && (
				<span className="battle-poison-status" style={{ order: poison.id }} title={poisonLabel} aria-label={poisonLabel}>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path d="M12 1.5C10 5 4 10.5 4 15a8 8 0 0 0 16 0C20 10.5 14 5 12 1.5Z" />
						<path d="M8 15a4 4 0 0 0 3 4" fill="none" stroke="#efffe1" strokeWidth="1.8" strokeLinecap="round" />
					</svg>
					<b>{poison.stacks}</b>
				</span>
			)}
		</span>
	);
}
type BattleTeams = [BattlePersona[], BattlePersona[]];

function gymPartner(team: BattlePersona[]) {
	return team.find((card) => card.id !== "antoine" && card.currentHp > 0 && !card.inert && card.kit.gymCritPercent < 100);
}


type MatchResult = PlayerIndex | "draw";


function blocksReactions(team: BattlePersona[]) {
	return team.some((card) => card.currentHp > 0 && passiveOf(card) === "gabriel");
}

function canReactivate(card: BattlePersona, phase: number) {
	return card.inert && card.currentHp > 0 && card.kit.vapeTurn < phase && passiveOf(card) !== "jad";
}

function getMatchResult(teams: BattleTeams): MatchResult | null {
	const [one, two] = teams.map((team) => team.reduce((hp, card) => hp + card.currentHp, 0));
	const hasRevival = (team: BattlePersona[]) => team.some((card) => card.currentHp === 0 && card.kit.revivalTurn > 0);
	if (one === 0 || two === 0) {
		// Only a revival on a defeated team can change an elimination result.
		if ((one === 0 && hasRevival(teams[0])) || (two === 0 && hasRevival(teams[1]))) return null;
	} else if (teams.some((team) => hasRevival(team) || team.some((card) => card.currentHp > 0 && !card.inert))) {
		return null;
	}
	if (one === two) return "draw";
	return one > two ? 0 : 1;
}
type BattleObjectId = (typeof catalog.objects)[number]["id"];
type BattleObjectSlots = (BattleObjectId | null)[];
type BattleObjects = [BattleObjectSlots, BattleObjectSlots];
type PendingPlayAction =
	| { kind: "destroy-object"; sourcePlayer: PlayerIndex; targetPlayer: PlayerIndex }
	| { kind: "kit-target"; prompt: string; allows: (target: Combatant, hp: number) => boolean; resolve: (target: Combatant) => void; required: boolean }
	| null;
const pressureCost = (actor: BattlePersona) => Math.round(actor.currentHp * 0.05);
const canAffordPressure = (skill: Skill, actor: BattlePersona) =>
	skill.id !== "kenny" || skill.kind !== "ability2" || actor.currentHp > pressureCost(actor);
type CombatChoice = { mandatory?: boolean; title: string; description?: string; onCancel?: () => void; options: { label: string; disabled?: boolean; choose: () => void }[] };
type CombatRange = { title: string; description: string | ((value: number) => string); label: string; min: number; max: number; confirm: (value: number) => void };
type CombatRoll = { id: number; title: string; description: string; count: number; showDamage: boolean; damageMultiplier: number; resolve: (result: DiceRollResult) => void };

type VictorRoll = { player: PlayerIndex; sourcePersonaId: string; result: DiceRollResult | null } | null;
type JesusUltimateState = { player: PlayerIndex; personaId: string; protectedTurnsRemaining: number; immuneThisTurn: boolean; pendingStart: boolean };
type TargetingDrag = {
	pointerId: number;
	sourcePlayer: PlayerIndex;
	sourcePersonaId: string;
	startX: number;
	startY: number;
	currentX: number;
	currentY: number;
	moved: boolean;
	hoveredTarget: { player: PlayerIndex; personaId: string } | null;
};
function TweakTotal({ value }: { value: number }) {
	// Show the net change when several effects resolve together for this Duo.
	const [change, setChange] = useState({ value: 0, delta: 0 });
	if (value !== change.value) {
		setChange({ value, delta: value - change.value });
	}

	const { delta } = change;
	return (
		<strong key={value} className="battle-tweak-value" data-change={delta > 0 ? "gain" : delta < 0 ? "spend" : undefined}>
			{value}
			{delta !== 0 && (
				<small aria-hidden="true">
					{delta > 0 ? "+" : "−"}{Math.abs(delta)}
				</small>
			)}
		</strong>
	);
}

type TweakOrb = {
	id: number;
	startX: number;
	startY: number;
	deltaX: number;
	deltaY: number;
	delay: number;
	duration: number;
};

function TargetingTrail({ drag }: { drag: TargetingDrag }) {
	return createPortal(
		<svg className="battle-targeting-trail" width="100%" height="100%" aria-hidden="true">
			<line className="battle-targeting-trail-core" x1={drag.startX} y1={drag.startY} x2={drag.currentX} y2={drag.currentY} />
			<circle className="battle-targeting-origin" cx={drag.startX} cy={drag.startY} r="5" />
			<circle className="battle-targeting-reticle" cx={drag.currentX} cy={drag.currentY} r="12" />
			<circle className="battle-targeting-point" cx={drag.currentX} cy={drag.currentY} r="3" />
		</svg>,
		document.body,
	);
}

function TweakOrbLayer({ orbs }: { orbs: TweakOrb[] }) {
	return createPortal(
		<div className="tweak-orb-layer" aria-hidden="true">
			{orbs.map((orb) => {
				const style = {
					left: `${orb.startX}px`,
					top: `${orb.startY}px`,
					"--tweak-orb-x": `${orb.deltaX}px`,
					"--tweak-orb-y": `${orb.deltaY}px`,
					"--tweak-orb-delay": `${orb.delay}ms`,
					"--tweak-orb-duration": `${orb.duration}ms`,
				} as CSSProperties;
				return <span className="tweak-gain-orb" style={style} key={orb.id} />;
			})}
		</div>,
		document.body,
	);
}

function replaceTokens(template: string, tokens: Record<string, string | number>) {
	return Object.entries(tokens).reduce((result, [token, value]) => result.replaceAll(`{${token}}`, String(value)), template);
}

function rollHiddenD6() {
	return Math.floor(Math.random() * 6) + 1;
}

function getAbilityCost(persona: Persona, kind: "ability1" | "ability2" | "ultimate") {
	const cost = persona.abilities.find((ability) => ability.kind === kind)?.cost;
	if (!cost) return "0";
	return cost.match(/\d+(?:[.,]\d+)?/)?.[0] ?? "?";
}

function getAbilityName(persona: Persona, kind: "ability1" | "ability2" | "ultimate", fallback: string) {
	return persona.abilities.find((ability) => ability.kind === kind)?.name ?? fallback;
}

// Combat cascades (such as a hit, recoil, and revival) need the result of the
// preceding step even when React batches all of their renders.
function useCombatState<T>(initial: T) {
	const latest = useRef(initial);
	const [value, setValue] = useState(initial);
	const update = useCallback((action: SetStateAction<T>) => {
		const next = typeof action === "function" ? (action as (previous: T) => T)(latest.current) : action;
		latest.current = next;
		setValue(next);
	}, []);
	return [value, update, latest] as const;
}

function ReactionFace({ card, content }: { card: ReactionCard; content: GameContent }) {
	const details = content.bestiary.cards[card.id];
	return (
		<span className="reaction-face" data-tier={card.rarity}>
			<small>{content.bestiary.rarities[card.rarity - 1]}</small>
			<svg viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
				<path d={card.outline} />
				<path d={card.detail} />
			</svg>
			<strong>{details.name}</strong>
			{details.badge && <em>{details.badge}</em>}
		</span>
	);
}

function spawnBattlePersona(persona: GameContent["personas"][number]): BattlePersona {
	const personaId = persona.id;
	const maxHp = Math.max(1, Number(persona?.health) || 1);
	return { id: personaId, currentHp: maxHp, maxHp, damageTrailHp: maxHp, hitFlash: 0, inert: false, burns: [], kit: createKitState(personaId) };
}

function CombatChoiceDialog({ title, description, children, mandatory, cancelLabel, onCancel }: {
	title: string;
	mandatory?: boolean;
	description?: string;
	children: ReactNode;
	cancelLabel: string;
	onCancel: () => void;
}) {
	const dialogRef = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const dialog = dialogRef.current;
		if (!dialog) return;
		dialog.showModal();
		return () => dialog.close();
	}, []);

	return createPortal(
		<dialog
			ref={dialogRef}
			className="battle-ultimate-backdrop"
			aria-label={title}
			onCancel={(event) => {
				event.preventDefault();
				if (!mandatory) onCancel();
			}}
			onClick={(event) => {
				if (!mandatory && event.target === event.currentTarget) onCancel();
			}}
		>
			<section className="battle-ultimate-panel battle-combat-choice">
				<header>
					<h2>{title}</h2>
					{description && <p>{description}</p>}
				</header>
				<div className="battle-ultimate-actions">{children}</div>
				{!mandatory && <button className="battle-choice-cancel" type="button" onClick={onCancel}>
					{cancelLabel}
				</button>}
			</section>
		</dialog>,
		document.body,
	);
}

function objectCapacity(hasMarion: boolean) {
	return hasMarion ? 4 : 3;
}

function emptyDecks(): BattleObjects {
	return [[null, null, null], [null, null, null]];
}

function ObjectIcon({ id }: { id: BattleObjectId }) {
	const art = catalog.objects.find((entry) => entry.id === id);
	if (!art) return null;
	return (
		<svg viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
			<path d={art.outline} />
			<path d={art.detail} />
		</svg>
	);
}
function findSynergy(content: GameContent, personaIds: string[]) {
	if (personaIds.length !== 2) return null;
	const selectedNames = personaIds.map((personaId) => content.personas.find((persona) => persona.id === personaId)?.name).filter(Boolean) as string[];

	for (const category of content.bestiary.synergies) {
		const synergy = category.synergies.find((entry) => selectedNames.every((name) => entry.personas.some((persona) => persona.name === name)));
		if (synergy) return { category, synergy };
	}

	return null;
}

function Play({ onMenu, content, language, onLanguageChange, musicMuted, onMusicToggle }: { onMenu: () => void; content: GameContent; language: Language; onLanguageChange: (language: Language) => void } & MusicControlProps) {
	const [phase, setPhase] = useState<PlayPhase>("setup");
	const [activePicker, setActivePicker] = useState<PlayerIndex>(0);
	const [personaPicker, setPersonaPicker] = useState<{ player: PlayerIndex; slot: number } | null>(null);
	const [selectedTeams, setSelectedTeams] = useState<SelectedTeams>([
		[null, null],
		[null, null],
	]);
	const [battleTeams, setBattleTeams, liveTeams] = useCombatState<BattleTeams | null>(null);
	const [activePlayer, setActivePlayer] = useState<PlayerIndex>(0);
	const [phaseNumber, setPhaseNumber] = useState(1);
	const phaseRef = useRef(1);
	// A numbered turn contains two alternating action phases. Short effects use the phase clock.
	const turnNumber = Math.ceil(phaseNumber / 2);
	const dealtDirectDamage = useRef<[boolean, boolean]>([false, false]);
	const [drawNotice, setDrawNotice] = useState<[number, number]>([0, 0]);
	const [reactionQueue, setReactionQueue] = useState<{ player: PlayerIndex; card: ReactionCard; key: number }[]>([]);
	const playedReaction = reactionQueue[0];
	const reactionSerial = useRef(0);
	const [immediateCards, setImmediateCards] = useState<{ player: PlayerIndex; card: ReactionCard }[]>([]);
	const [tweakPools, setTweakPools, liveTweak] = useCombatState<[number, number]>([0, 0]);
	const [openPlayerPanel, setOpenPlayerPanel] = useState<{ player: PlayerIndex; kind: "reactions" | "objects" } | null>(null);
	const [reactionDecks, setReactionDecks, liveReactions] = useCombatState<[ReactionDeck, ReactionDeck]>([createReactionDeck(), createReactionDeck()]);
	const [pendingAction, setPendingAction] = useState<PendingPlayAction>(null);
	const [chosenObjects, setChosenObjects] = useState<BattleObjects>(emptyDecks);
	const [objectPicker, setObjectPicker] = useState<{ player: PlayerIndex; slot: number } | null>(null);
	const [tooFarBonus, setTooFarBonus, bonusRef] = useCombatState(1);
	const [selectedPersonaId, setSelectedPersonaId] = useState<string | null>(null);
	const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
	const leaveMatchRef = useRef<HTMLDialogElement>(null);
	const [targetingDrag, setTargetingDrag] = useState<TargetingDrag | null>(null);
	const [hoveredBattleTarget, setHoveredBattleTarget] = useState<{ player: PlayerIndex; personaId: string } | null>(null);
	const [pendingUltimate, setPendingUltimate] = useState<Combatant | null>(null);
	const [reviewBoard, setReviewBoard] = useState(false);
	const [victorRoll, setVictorRoll] = useState<VictorRoll>(null);
	const [activeJesusUltimates, setActiveJesusUltimates] = useState<Record<string, boolean>>({});
	const [matchPrompt, setMatchPrompt] = useState<"leave" | "surrender" | null>(null);
	const [surrenderWinner, setSurrenderWinner] = useState<PlayerIndex | null>(null);
	const [battleObjects, setBattleObjects, liveObjects] = useCombatState<BattleObjects>(emptyDecks());
	const [combatChoice, setCombatChoice] = useState<CombatChoice | null>(null);
	const [combatRange, setCombatRange] = useState<CombatRange | null>(null);
	const [combatRoll, setCombatRoll] = useState<CombatRoll | null>(null);
	const combatRollId = useRef(0);
	const [damageResolving, setDamageResolving] = useState(false);
	const [combatImpacts, setCombatImpacts] = useState<CombatImpact[]>([]);
	const pendingReset = useRef<{ source: Combatant; price: number } | null>(null);
	const [tweakOrbs, setTweakOrbs] = useState<TweakOrb[]>([]);
	const [tweakGainPlayer, setTweakGainPlayer] = useState<PlayerIndex | null>(null);
	const [fullArtAvailability, setFullArtAvailability] = useState<Record<string, boolean>>({});
	const [fullArtChoices, setFullArtChoices] = useState<Record<string, boolean>>({});
	const damageTrailTimers = useRef<Record<string, number>>({});
	const hitFlashTimers = useRef<Record<string, number>>({});
	const tweakOrbTimerRef = useRef<number | null>(null);
	const tweakOrbSequenceRef = useRef(0);
	const hitAudioContextRef = useRef<AudioContext | null>(null);
	const hitAudioBufferRef = useRef<AudioBuffer | null>(null);
	const hitAudioOffsetRef = useRef(0);
	const hitAudioLoadRef = useRef<Promise<void> | null>(null);
	const hitFallbackAudioRef = useRef<HTMLAudioElement | null>(null);
	const popAudioBufferRef = useRef<AudioBuffer | null>(null);
	const popAudioOffsetRef = useRef(0);
	const popAudioLoadRef = useRef<Promise<void> | null>(null);
	const popFallbackAudioRef = useRef<HTMLAudioElement | null>(null);
	const popArrivalTimersRef = useRef<number[]>([]);
	const popScheduledSourcesRef = useRef<AudioBufferSourceNode[]>([]);
	const targetingDragRef = useRef<TargetingDrag | null>(null);
	const suppressTargetClickRef = useRef(false);
	const combatImpactSequenceRef = useRef(0);
	const combatImpactTimersRef = useRef<number[]>([]);
	const damageTimersRef = useRef<number[]>([]);
	const jesusUltimateRef = useRef<Record<string, JesusUltimateState>>({});
	const statusSequenceRef = useRef(0);
	const printedPersona = content.personas.find((entry) => entry.id === selectedPersonaId);
	const selectedCard = phase === "battle" && battleTeams?.flat().find((card) => card.id === selectedPersonaId);
	const selectedPersona = printedPersona && selectedCard && Object.keys(selectedCard.kit.edits).length ? {
		...printedPersona,
		abilities: printedPersona.abilities.map((entry) => {
			if (selectedCard.kit.edits[entry.kind] === undefined) return entry;
			const skill = skillAt(selectedCard, entry.kind);
			if (!skill) return { ...entry, name: language === "fr" ? "Supprimée" : "Removed", blocks: [], cost: undefined };
			const donor = content.personas.find((sheet) => sheet.id === skill.id);
			const replacement = donor?.abilities.find((ability) => ability.kind === skill.kind);
			return replacement ? { ...replacement, label: entry.label, kind: entry.kind } : entry;
		}),
	} : printedPersona;
	const ultimatePersona = pendingUltimate && sheetForBattle(pendingUltimate);
	const playerLabels: [string, string] = [content.playtest.playerOne, content.playtest.playerTwo];
	const activeTurnLabel = replaceTokens(content.playtest.activeTurn, { player: playerLabels[activePlayer] });
	const tr = (en: string, fr: string) => (language === "fr" ? fr : en);
	const deathReaction = battleTeams?.flatMap((team, index) => team.filter((persona) => persona.kit.deathReaction && persona.currentHp === 0).map((persona) => ({ player: index as PlayerIndex, personaId: persona.id })))[0];
	const hasCombatModal = Boolean(immediateCards.length || combatChoice || combatRange || combatRoll || pendingUltimate || victorRoll || matchPrompt);
	const resolving = hasCombatModal || damageResolving || Boolean(deathReaction);
	const result = surrenderWinner ?? (battleTeams && !resolving && !pendingAction ? getMatchResult(battleTeams) : null);
	const canPlayReactivation = battleTeams && reactionDecks[activePlayer].slots.some((card) => card?.effect === "reactivate")
		&& !blocksReactions(battleTeams[activePlayer])
		&& battleTeams.some((team) => team.some((card) => canReactivate(card, phaseNumber)));
	const skipTurn = Boolean(
		battleTeams && result === null && !resolving && !pendingAction && !selectedPersona && !settingsMenuOpen &&
		!canPlayReactivation && battleTeams[activePlayer].every((card) => card.inert || card.currentHp === 0 || card.kit.stunTurns > 0),
	);
	const boardLocked = resolving || result !== null || skipTurn;
	const showDeathReaction = deathReaction && !hasCombatModal && !pendingAction && !damageResolving;

	const prepareHitSound = useCallback(() => {
		if (hitAudioBufferRef.current) return Promise.resolve();
		if (hitAudioLoadRef.current) return hitAudioLoadRef.current;

		hitAudioLoadRef.current = (async () => {
			const AudioContextConstructor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
			if (!AudioContextConstructor) return;

			const context = hitAudioContextRef.current ?? new AudioContextConstructor({ latencyHint: "interactive" });
			hitAudioContextRef.current = context;
			const response = await fetch(hitSoundUrl);
			if (!response.ok) throw new Error(`Unable to load hit sound: ${response.status}`);
			const buffer = await context.decodeAudioData(await response.arrayBuffer());
			hitAudioBufferRef.current = buffer;
			hitAudioOffsetRef.current = findImpactOffset(buffer);
		})().catch(() => undefined);

		return hitAudioLoadRef.current;
	}, []);

	const playHitSound = useCallback(() => {
		const context = hitAudioContextRef.current;
		const buffer = hitAudioBufferRef.current;
		if (context && buffer && context.state === "running") {
			const source = context.createBufferSource();
			const gain = context.createGain();
			source.buffer = buffer;
			gain.gain.value = HIT_SOUND_VOLUME;
			source.connect(gain);
			gain.connect(context.destination);
			source.start(0, hitAudioOffsetRef.current);
			return;
		}
		if (context?.state === "suspended") void context.resume();

		const fallback = hitFallbackAudioRef.current;
		if (fallback) {
			fallback.pause();
			try {
				fallback.currentTime = hitAudioOffsetRef.current;
			} catch {
				fallback.currentTime = 0;
			}
			safelyPlay(fallback);
		}
		void prepareHitSound();
	}, [prepareHitSound]);

	const preparePopSound = useCallback(() => {
		if (popAudioBufferRef.current) return Promise.resolve();
		if (popAudioLoadRef.current) return popAudioLoadRef.current;

		popAudioLoadRef.current = (async () => {
			const AudioContextConstructor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
			if (!AudioContextConstructor) return;

			const context = hitAudioContextRef.current ?? new AudioContextConstructor({ latencyHint: "interactive" });
			hitAudioContextRef.current = context;
			const response = await fetch(popSoundUrl);
			if (!response.ok) throw new Error(`Unable to load pop sound: ${response.status}`);
			const buffer = await context.decodeAudioData(await response.arrayBuffer());
			popAudioBufferRef.current = buffer;
			popAudioOffsetRef.current = findImpactOffset(buffer);
		})().catch(() => undefined);

		return popAudioLoadRef.current;
	}, []);

	const clearScheduledPopSounds = useCallback(() => {
		popArrivalTimersRef.current.forEach((timer) => window.clearTimeout(timer));
		popArrivalTimersRef.current = [];
		popScheduledSourcesRef.current.forEach((source) => {
			try {
				source.stop();
			} catch {
				// The source already finished naturally.
			}
		});
		popScheduledSourcesRef.current = [];
	}, []);

	const schedulePopSounds = useCallback(
		(orbs: TweakOrb[]) => {
			clearScheduledPopSounds();
			const context = hitAudioContextRef.current;
			const buffer = popAudioBufferRef.current;

			if (context && buffer && context.state === "running") {
				const startTime = context.currentTime;
				orbs.forEach((orb) => {
					const source = context.createBufferSource();
					const gain = context.createGain();
					source.buffer = buffer;
					gain.gain.value = POP_SOUND_VOLUME;
					source.connect(gain);
					gain.connect(context.destination);
					source.start(startTime + (orb.delay + orb.duration) / 1000, popAudioOffsetRef.current);
					popScheduledSourcesRef.current.push(source);
					source.onended = () => {
						popScheduledSourcesRef.current = popScheduledSourcesRef.current.filter((entry) => entry !== source);
					};
				});
				return;
			}

			if (context?.state === "suspended") void context.resume();
			orbs.forEach((orb) => {
				const timer = window.setTimeout(() => {
					const template = popFallbackAudioRef.current;
					if (!template) return;
					const audio = template.cloneNode(true) as HTMLAudioElement;
					audio.volume = POP_SOUND_VOLUME;
					try {
						audio.currentTime = popAudioOffsetRef.current;
					} catch {
						audio.currentTime = 0;
					}
					safelyPlay(audio);
				}, orb.delay + orb.duration);
				popArrivalTimersRef.current.push(timer);
			});
			void preparePopSound();
		},
		[clearScheduledPopSounds, preparePopSound],
	);

	useEffect(() => {
		if (!selectedPersonaId) return;
		const previousOverflow = document.body.style.overflow;
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key === "Escape") setSelectedPersonaId(null);
		};
		document.body.style.overflow = "hidden";
		window.addEventListener("keydown", closeOnEscape);
		return () => {
			document.body.style.overflow = previousOverflow;
			window.removeEventListener("keydown", closeOnEscape);
		};
	}, [selectedPersonaId]);

	useEffect(() => {
		if (!personaPicker) return;
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key === "Escape" && !selectedPersonaId) setPersonaPicker(null);
		};
		window.addEventListener("keydown", closeOnEscape);
		return () => window.removeEventListener("keydown", closeOnEscape);
	}, [personaPicker, selectedPersonaId]);

	useEffect(() => {
		const fallback = new Audio(hitSoundUrl);
		fallback.preload = "auto";
		fallback.volume = HIT_SOUND_VOLUME;
		fallback.load();
		hitFallbackAudioRef.current = fallback;
		const popFallback = new Audio(popSoundUrl);
		popFallback.preload = "auto";
		popFallback.volume = POP_SOUND_VOLUME;
		popFallback.load();
		popFallbackAudioRef.current = popFallback;
		void prepareHitSound();
		void preparePopSound();

		const unlockHitAudio = () => {
			void prepareHitSound();
			void preparePopSound();
			const context = hitAudioContextRef.current;
			if (context?.state === "suspended") void context.resume();
		};

		window.addEventListener("pointerdown", unlockHitAudio, { capture: true, once: true });
		window.addEventListener("keydown", unlockHitAudio, { capture: true, once: true });

		return () => {
			window.removeEventListener("pointerdown", unlockHitAudio, true);
			window.removeEventListener("keydown", unlockHitAudio, true);
			fallback.pause();
			hitFallbackAudioRef.current = null;
			popFallback.pause();
			popFallbackAudioRef.current = null;
			clearScheduledPopSounds();
			const context = hitAudioContextRef.current;
			if (context && context.state !== "closed") void context.close();
			hitAudioContextRef.current = null;
			hitAudioBufferRef.current = null;
			hitAudioLoadRef.current = null;
			popAudioBufferRef.current = null;
			popAudioLoadRef.current = null;
		};
	}, [clearScheduledPopSounds, prepareHitSound, preparePopSound]);

	useEffect(() => {
		if (tweakOrbs.length === 0) return;
		schedulePopSounds(tweakOrbs);
	}, [schedulePopSounds, tweakOrbs]);

	useEffect(
		() => () => {
			Object.values(damageTrailTimers.current).forEach((timer) => window.clearTimeout(timer));
			Object.values(hitFlashTimers.current).forEach((timer) => window.clearTimeout(timer));
			combatImpactTimersRef.current.forEach((timer) => window.clearTimeout(timer));
			damageTimersRef.current.forEach((timer) => window.clearTimeout(timer));
			if (tweakOrbTimerRef.current !== null) window.clearTimeout(tweakOrbTimerRef.current);
		},
		[],
	);

	const readyToPlay = selectedTeams.every((team, side) => {
		const slots = chosenObjects[side];
		return team.every(Boolean) && slots.length === objectCapacity(team.includes("marion"))
			&& slots.every(Boolean) && new Set(slots).size === slots.length;
	});

	const changeTeams = (edit: (teams: SelectedTeams) => SelectedTeams) => {
		const next = edit(selectedTeams);
		setSelectedTeams(next);
		setChosenObjects((current) => {
			const resize = (player: PlayerIndex) => Array.from(
				{ length: objectCapacity(next[player].includes("marion")) },
				(_, index) => current[player][index] ?? null,
			);
			return [resize(0), resize(1)];
		});
	};

	const chooseObject = (id: BattleObjectId) => {
		if (!objectPicker) return;
		const { player, slot } = objectPicker;
		const slots = [...chosenObjects[player]];
		const previous = slots.indexOf(id);
		if (previous === slot || (previous >= 0 && !slots[slot])) return;
		if (previous >= 0) slots[previous] = slots[slot];
		slots[slot] = id;
		const next: BattleObjects = [...chosenObjects];
		next[player] = slots;
		setChosenObjects(next);
		const empty = slots.indexOf(null);
		setObjectPicker(empty < 0 ? null : { player, slot: empty });
	};


	const togglePersona = (persona: Persona) => {
		if (persona.placeholder) return;
		changeTeams((current) => {
			const next: SelectedTeams = [[...current[0]], [...current[1]]];
			const selected = next[activePicker];
			const selectedIndex = selected.indexOf(persona.id);
			if (selectedIndex >= 0) selected[selectedIndex] = null;
			else {
				const emptySlot = selected.indexOf(null);
				if (emptySlot >= 0) selected[emptySlot] = persona.id;
			}
			return next;
		});
	};

	const openPersonaPicker = (player: PlayerIndex, slot: number) => {
		setActivePicker(player);
		if (window.matchMedia("(max-width: 680px)").matches) setPersonaPicker({ player, slot });
		else setPersonaPicker(null);
	};

	const selectPersonaForSlot = (persona: Persona) => {
		if (!personaPicker || persona.placeholder) return;
		changeTeams((current) => {
			const next: SelectedTeams = [[...current[0]], [...current[1]]];
			const team = next[personaPicker.player];
			const existingIndex = team.indexOf(persona.id);
			if (existingIndex >= 0 && existingIndex !== personaPicker.slot) {
				[team[existingIndex], team[personaPicker.slot]] = [team[personaPicker.slot], team[existingIndex]];
			} else team[personaPicker.slot] = persona.id;
			return next;
		});
		setPersonaPicker(null);
	};

	const startBattle = () => {
		setSurrenderWinner(null);
		setMatchPrompt(null);
		if (!readyToPlay) return;
		const teams = selectedTeams.map((team) =>
			team
				.filter((personaId): personaId is string => Boolean(personaId))
				.map((personaId) => {
				const persona = content.personas.find((entry) => entry.id === personaId)!;
				return spawnBattlePersona(persona);
				}),
		) as unknown as BattleTeams;
		setBattleTeams(teams);
		const generatedTweak = selectedTeams.map((team) => team.reduce((total, personaId) => total + (Number(content.personas.find((persona) => persona.id === personaId)?.tweak) || 0), 0)) as [number, number];
		setTweakPools([generatedTweak[0], 0]);
		setActivePlayer(0);
		setPhaseNumber(1);
		setOpenPlayerPanel(null);
		const startingDeck = (side: PlayerIndex) => createReactionDeck(teams[side].some((card) => passiveOf(card) === "yan") ? 3 : 2);
		setReactionDecks([startingDeck(0), startingDeck(1)]);
		phaseRef.current = 1;
		dealtDirectDamage.current = [false, false];
		setDrawNotice([0, 0]);
		setReactionQueue([]);
		setImmediateCards([]);
		setPendingAction(null);
		setTooFarBonus(1);
		setBattleObjects(chosenObjects);
		setPendingUltimate(null);
		setReviewBoard(false);
		setVictorRoll(null);
		setActiveJesusUltimates({});
		setCombatImpacts([]);
		pendingReset.current = null;
		jesusUltimateRef.current = {};
		statusSequenceRef.current = 0;
		setPersonaPicker(null);
		targetingDragRef.current = null;
		setTargetingDrag(null);
		setPhase("battle");
		runTurnStart(0);
	};

	const queueDamageTrail = (player: PlayerIndex, personaId: string) => {
		const timerKey = `${player}:${personaId}`;
		const existingTimer = damageTrailTimers.current[timerKey];
		if (existingTimer) window.clearTimeout(existingTimer);

		damageTrailTimers.current[timerKey] = window.setTimeout(() => {
			setBattleTeams((current) => {
				if (!current) return current;
				const next = current.map((team) => team.map((persona) => ({ ...persona }))) as BattleTeams;
				const target = next[player].find((persona) => persona.id === personaId);
				if (target) target.damageTrailHp = target.currentHp;
				return next;
			});
			delete damageTrailTimers.current[timerKey];
		}, 850);
	};

	const queueHitFlash = (player: PlayerIndex, personaId: string) => {
		const timerKey = `${player}:${personaId}`;
		const existingTimer = hitFlashTimers.current[timerKey];
		if (existingTimer) window.clearTimeout(existingTimer);

		hitFlashTimers.current[timerKey] = window.setTimeout(() => {
			setBattleTeams((current) => {
				if (!current) return current;
				const next = current.map((team) => team.map((persona) => ({ ...persona }))) as BattleTeams;
				const target = next[player].find((persona) => persona.id === personaId);
				if (target) target.hitFlash = 0;
				return next;
			});
			delete hitFlashTimers.current[timerKey];
		}, 190);
	};

	const showCombatImpact = (player: PlayerIndex, personaId: string, value: number, kind: CombatImpact["kind"], label?: string) => {
		const target = document.querySelector<HTMLElement>(`[data-battle-player="${player}"][data-battle-persona="${personaId}"]`);
		if (!target) return;
		const bounds = target.getBoundingClientRect();
		const id = ++combatImpactSequenceRef.current;
		setCombatImpacts((current) => [...current, { id, x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2, value, kind, label }]);
		const timer = window.setTimeout(
			() => {
				setCombatImpacts((current) => current.filter((impact) => impact.id !== id));
				combatImpactTimersRef.current = combatImpactTimersRef.current.filter((entry) => entry !== timer);
			},
			kind === "burn" || kind === "poison" ? 620 : 980,
		);
		combatImpactTimersRef.current.push(timer);
	};

	const readPersona = ({ player, personaId }: Combatant) => liveTeams.current?.[player].find((persona) => persona.id === personaId);
	const livingTeam = (player: PlayerIndex): Combatant[] => (liveTeams.current?.[player] ?? []).filter((persona) => persona.currentHp > 0).map(({ id }) => ({ player, personaId: id }));
	const displayName = (id: string) => content.personas.find((persona) => persona.id === id)?.name ?? id;
	const abilityName = (id: string, ability: SkillSlot) => content.personas.find((persona) => persona.id === id)?.abilities.find((entry) => entry.kind === ability)?.name ?? id;

	const skillName = (skill: Skill) => abilityName(skill.id, skill.kind);
	const equippedName = (card: BattlePersona, slot: BattleAbility) => {
		const skill = skillAt(card, slot);
		return skill ? skillName(skill) : tr("Removed", "Supprimée");
	};
	const field = () => [...livingTeam(0), ...livingTeam(1)];

	const equippedUltimateId = (card?: BattlePersona) => card && skillAt(card, "ultimate")?.id;
	function sheetForBattle(target: Combatant) {
		const card = battleTeams?.[target.player].find((entry) => entry.id === target.personaId);
		const sheet = content.personas.find((entry) => entry.id === target.personaId);
		if (!card || !sheet) return;
		const skill = skillAt(card, "ultimate");
		const donor = content.personas.find((entry) => entry.id === skill?.id);
		return donor && donor !== sheet ? { ...donor, name: sheet.name } : sheet;
	}
	const reactionsBlocked = (player: PlayerIndex) => blocksReactions(liveTeams.current?.[player] ?? []);


	const isHidden = (target: Combatant) => (readPersona(target)?.kit.vapeTurn ?? 0) >= phaseRef.current;
	const canTarget = (target: Combatant) => (readPersona(target)?.currentHp ?? 0) > 0 && !isHidden(target);
	const sameCard = (a: Combatant, b: Combatant) => a.player === b.player && a.personaId === b.personaId;
	const productionFor = (persona: BattlePersona) => {
		const base = Number(content.personas.find((entry) => entry.id === persona.id)?.tweak) || 0;
		return base + Number(hasSkill(persona, "marion", "ability1")) * persona.kit.lureEliminations;
	};

	const updatePersona = ({ player, personaId }: Combatant, update: (persona: BattlePersona) => BattlePersona) => {
		setBattleTeams((current) => {
			if (!current) return current;
			const team = current[player].map((persona) => (persona.id === personaId ? update(persona) : persona));
			return player === 0 ? [team, current[1]] : [current[0], team];
		});
	};

	const updateKit = (target: Combatant, update: (kit: KitState) => KitState) => {
		updatePersona(target, (persona) => ({ ...persona, kit: update(persona.kit) }));
	};

	const gainTweak = (player: PlayerIndex, amount: number) => {
		setTweakPools((current) => {
			const pools: [number, number] = [...current];
			pools[player] += amount;
			return pools;
		});
	};

	const healPersona = (target: Combatant, amount: number, revive = false, label?: string) => {
		const persona = readPersona(target);
		if (!persona || (!revive && persona.currentHp <= 0)) return;
		const healed = Math.min(amount, persona.maxHp - persona.currentHp);
		if (healed <= 0) {
			if (label) showCombatImpact(target.player, target.personaId, 0, "heal", label);
			return;
		}
		updatePersona(target, (current) => {
			const currentHp = current.currentHp + healed;
			return { ...current, currentHp, damageTrailHp: Math.max(currentHp, current.damageTrailHp) };
		});
		showCombatImpact(target.player, target.personaId, healed, "heal", label ?? (revive ? tr("Revived", "Ranimé") : tr("Heal", "Soin")));
	};

	const reviveSamuel = (target: Combatant) => {
		updateKit(target, (kit) => ({ ...kit, revivalTurn: 0 }));
		const roll = rollHiddenD6();
		const hp = revivalHp(roll);
		if (hp) healPersona(target, hp, true);
		else showCombatImpact(target.player, target.personaId, roll, "miss", "QUOIII");
	};

	const destroyObjectAt = (player: PlayerIndex, slot: number) => {
		const object = liveObjects.current[player][slot];
		if (!object) return;
		setBattleObjects((current) => {
			const next = current.map((slots) => [...slots]) as BattleObjects;
			next[player][slot] = null;
			return next;
		});
	};

	const rollAttackCrit = (source: Combatant, basePercent = 0) => {
		const kit = readPersona(source)?.kit;
		const chance = kit ? attackCritChance(kit, basePercent) : basePercent;
		return chance >= 100 || (chance > 0 && rollChance(chance / 100));
	};

	const damagePersona = (
		player: PlayerIndex,
		personaId: string,
		damage: number,
		options: {
			source?: Combatant;
			critical?: boolean;
			criticalDamage?: number;
			bypassImmunity?: boolean;
			label?: string;
			impactKind?: "damage" | "burn" | "poison" | "slash";
			grape?: boolean;
			effect?: boolean;
			reflected?: boolean;
		} = {},
	) => {
		const target = { player, personaId };
		const persona = readPersona(target);
		if (!persona || persona.currentHp <= 0 || damage <= 0) return 0;
		const turn = phaseRef.current;
		const attack = Boolean(options.source) && !options.effect && !options.bypassImmunity;
		const ultimateState = jesusUltimateRef.current[`${player}:${personaId}`];
		const mentorProtected = passiveOf(persona) === "charbel" && !persona.inert && attack && persona.kit.mentorHitTurn === turn;
		const immune = !options.bypassImmunity && (persona.kit.jackpotUntilPhase >= turn || mentorProtected || Boolean(ultimateState?.immuneThisTurn));
		const attackerKit = attack && options.source ? readPersona(options.source)?.kit : undefined;
		const attackBonus = attackerKit?.attackBonusPercent ?? 0;
		const marked = attackerKit?.samuraiTarget === personaId && attackerKit.samuraiUntil >= turn;
		const lastStand = options.source && passiveOf(readPersona(options.source)) === "seb" && attackerKit?.deathReaction;
		const critical = attack && options.source && !immune && (options.critical ?? rollAttackCrit(options.source));
		const baseDamage = critical ? (options.criticalDamage ?? damage * 2) : damage;
		const fullDamage = turnAttackDamage(baseDamage * (lastStand ? 2 : 1) * (marked ? 1.5 : 1), attackBonus);
		const guarded = hasSkill(persona, "antoine", "ability2") && persona.kit.tunnelTurn >= turn && !options.bypassImmunity;
		const intendedDamage = guarded ? Math.round(fullDamage / 2) : fullDamage;
		const tenacitySlot = liveObjects.current[player].indexOf("tenacity");
		const fox = passiveOf(persona) === "oscar" && !persona.inert && !persona.kit.foxUsed && attack && !immune && intendedDamage >= persona.currentHp;
		const lethal = !fox && !options.grape && !immune && intendedDamage >= persona.currentHp;
		const borrowed = lethal && persona.kit.copiedTenacityTurn === turn;
		const hasTenacity = lethal && !borrowed && tenacitySlot >= 0;
		if (hasTenacity) destroyObjectAt(player, tenacitySlot);
		const nextHp = immune ? persona.currentHp : Math.max(fox || borrowed || hasTenacity ? 1 : 0, persona.currentHp - intendedDamage);
		const appliedDamage = persona.currentHp - nextHp;
		if (attack && options.source && options.source.player !== player && appliedDamage > 0 && Math.ceil(phaseRef.current / 2) % 2 === 1) {
			dealtDirectDamage.current[options.source.player] = true;
		}
		playHitSound();
		showCombatImpact(player, personaId, immune || fox || borrowed || hasTenacity ? appliedDamage : intendedDamage, immune ? "immune" : (options.impactKind ?? "damage"), immune ? content.playtest.immune : fox ? tr("Fox", "Renard") : borrowed ? content.playtest.tenacity : hasTenacity ? content.bestiary.cards.tenacity.name : critical ? tr("Critical", "Critique") : options.label);
		if (immune) return 0;
		updatePersona(target, (current) => ({
			...current,
			damageTrailHp: Math.max(current.damageTrailHp, current.currentHp),
			currentHp: nextHp,
			hitFlash: current.hitFlash + 1,
			burns: nextHp === 0 ? [] : current.burns,
			kit: {
				...current.kit,
				...(nextHp === 0 && { samuraiTarget: "", samuraiUntil: 0 }),
				foxUsed: current.kit.foxUsed || fox,
				copiedTenacityTurn: borrowed ? 0 : current.kit.copiedTenacityTurn,
				risingCrit: passiveOf(persona) === "seb" && attack && !current.inert ? Math.min(100, current.kit.risingCrit + 1) : current.kit.risingCrit,
				poison: nextHp === 0 ? null : current.kit.poison,
				belowHalf: current.kit.belowHalf || (passiveOf(persona) === "tom" && nextHp <= current.maxHp / 2),
				mentorHitTurn: passiveOf(persona) === "charbel" && attack ? turn : current.kit.mentorHitTurn,
				revivalTurn: passiveOf(persona) === "samuel" && !current.inert && nextHp === 0 ? turn + (turn % 2) + 1 : current.kit.revivalTurn,
				deathReaction: nextHp === 0 && !current.inert && (hasSkill(persona, "seb", "ultimate") || (hasSkill(persona, "paul", "ultimate") && !current.kit.cigKingUsed) || (hasSkill(persona, "xi", "ultimate") && Boolean(options.grape) && current.kit.credits > 0)),
			},
		}));
		if (passiveOf(persona) === "xi" && !persona.inert && appliedDamage > 0) gainTweak(player, options.source && passiveOf(readPersona(options.source)) === "andrei" ? 2 : 1);
		if (nextHp === 0) {
			tryTransformation(target);
			doubleTooFar();
			for (const side of [0, 1] as const) {
				for (const card of liveTeams.current?.[side] ?? []) {
					if (card.id === "kenny" || hasSkill(card, "marion", "ability1")) {
						updateKit({ player: side, personaId: card.id }, (kit) => ({ ...kit, lureEliminations: kit.lureEliminations + 1 }));
					}
				}
			}
		}
		if (nextHp === 0 && (passiveOf(persona) === "yan" || passiveOf(persona) === "marion")) syncDeckSlots(player);
		const attacker = options.source;
		const selfHit = attacker?.player === player && attacker.personaId === personaId;
		const reflects = passiveOf(persona) === "kenny" && persona.kit.reflectTurn >= turn && !options.reflected && !selfHit;
		if (!persona.inert && attacker && appliedDamage > 0 && (reflects || (passiveOf(persona) === "andrei" && attack && !selfHit))) {
			damagePersona(attacker.player, attacker.personaId, reflects ? appliedDamage : Math.round(appliedDamage * 0.2), {
				source: target,
				effect: true,
				reflected: true,
				label: tr("Reflected", "Renvoi"),
			});
		}
		if (personaId === "samuel" && readPersona(target)?.currentHp === 0 && persona.kit.mushTurn === turn) reviveSamuel(target);
		queueDamageTrail(player, personaId);
		queueHitFlash(player, personaId);
		return appliedDamage;
	};

	const damageTeam = (player: PlayerIndex, damage: number, source: Combatant, sharedCrit?: { critical: boolean; criticalDamage: number }) => {
		livingTeam(player).forEach(({ personaId }) => damagePersona(player, personaId, damage, { source, ...sharedCrit }));
	};

	const tunnelTarget = (source: Combatant) => livingTeam(opponentOf(source.player)).find((target) => !isHidden(target) && readPersona(target)?.kit.tunnelTurn === phaseRef.current);

	const attackTarget = (source: Combatant, target: Combatant, damage: number) => {
		const redirected = tunnelTarget(source) ?? target;
		if (isHidden(redirected)) return 0;
		return damagePersona(redirected.player, redirected.personaId, damage, { source });
	};


	const applyBurns = (player: PlayerIndex, personaId: string, count: number) => {
		setBattleTeams((current) => {
			if (!current) return current;
			const next = current.map((team) => team.map((persona) => ({ ...persona, burns: [...persona.burns] }))) as BattleTeams;
			const target = next[player].find((persona) => persona.id === personaId);
			if (target && target.currentHp > 0) target.burns.push({ id: ++statusSequenceRef.current, count, turnsRemaining: 2 });
			return next;
		});
	};

	const scheduleDamageTick = (delay: number, resolve: () => void) => {
		setDamageResolving(true);
		const timer = window.setTimeout(() => {
			resolve();
			damageTimersRef.current = damageTimersRef.current.filter((entry) => entry !== timer);
			if (!damageTimersRef.current.length) setDamageResolving(false);
		}, delay);
		damageTimersRef.current.push(timer);
	};

	const scheduleRandomHits = (source: Combatant, count: number, strike: (target: Combatant, hit: number) => void) => {
		const opponent = opponentOf(source.player);
		for (let hit = 1; hit <= count; hit++) {
			scheduleDamageTick((hit - 1) * 520, () => {
				const targets = [...livingTeam(source.player), ...livingTeam(opponent)];
				if (targets.length) strike(targets[rollInteger(0, targets.length - 1)], hit);
			});
		}
	};

	const scheduleStatusDamage = (target: Combatant, count: number, damage: number, impactKind: "burn" | "poison") => {
		const label = impactKind === "burn" ? content.playtest.burns : "Poison";
		const hp = readPersona(target)?.currentHp ?? 0;
		const ticks = Math.min(count, Math.ceil(hp / damage));
		for (let tick = 0; tick < ticks; tick += 1) {
			scheduleDamageTick(tick * 150, () => {
				damagePersona(target.player, target.personaId, damage, { label, impactKind });
			});
		}
	};

	const tickTurnDamage = (player: PlayerIndex) => {
		// Tick Poison once per shared turn and Burns on the affected Duo’s action phase.
		for (const side of player === 0 ? [0, 1] as const : []) {
			for (const target of livingTeam(side)) {
				const poison = readPersona(target)?.kit.poison;
				if (!poison) continue;
				scheduleStatusDamage(target, poison.stacks, 2, "poison");
				updateKit(target, (kit) => ({
					...kit,
					poison: kit.poison && kit.poison.turnsRemaining > 1 ? { ...kit.poison, turnsRemaining: kit.poison.turnsRemaining - 1 } : null,
				}));
			}
		}
		tickBurns(player);
	};

	const tickBurns = (player: PlayerIndex) => {
		liveTeams.current?.[player].forEach((persona) => {
			const burnCount = getBurnCount(persona);
			if (persona.currentHp <= 0 || burnCount <= 0) return;
			scheduleStatusDamage({ player, personaId: persona.id }, burnCount, 5, "burn");
		});

		setBattleTeams((current) => {
			if (!current) return current;
			const next = current.map((team) => team.map((persona) => ({ ...persona, burns: [...persona.burns] }))) as BattleTeams;
			next[player].forEach((persona) => {
				if (persona.currentHp <= 0) persona.burns = [];
				else persona.burns = persona.burns.map((stack) => ({ ...stack, turnsRemaining: stack.turnsRemaining - 1 })).filter((stack) => stack.turnsRemaining > 0);
			});
			return next;
		});
	};

	const spendTweak = (player: PlayerIndex, amount: number) => {
		if (liveTweak.current[player] < amount) return false;
		gainTweak(player, -amount);
		return true;
	};

	const usesSheetCosts = (id: string) => hasPersonaKit(id) || id === "jesus" || id === "victor";
	const abilityCost = (persona: BattlePersona, ability: BattleAbility, turn: number, skill = skillAt(persona, ability)) => {
		if (!skill || skill.kind === "passive") return 0;
		if (eyeCost(skill)) return eyeCost(skill);
		if (skill.id === "marion" && skill.kind === "ability1") return 2;
		if (skill.id === "jad" && skill.kind === "ability1") return 1;
		const variableBet = skill.id === "fred" && skill.kind === "ability1";
		const sheet = content.personas.find((entry) => entry.id === skill.id);
		const useCost = usesSheetCosts(skill.id);
		const base = variableBet ? 1 : useCost && sheet ? Number(getAbilityCost(sheet, skill.kind)) || 0 : 0;
		return effectiveCost(base, persona.kit, ability, turn, variableBet);
	};

	// Wait for any dice or choice overlay opened by the ability to clear.
	useEffect(() => {
		if (hasCombatModal || !pendingReset.current) return;
		const { source, price } = pendingReset.current;
		pendingReset.current = null;
		showCombatImpact(source.player, source.personaId, price, "tweak", "RESET");
	});

	const payAbilityCost = (source: Combatant, price: number, resetChance: number) => {
		if (!spendTweak(source.player, price)) return false;
		if (price > 0 && resetChance > 0 && rollChance(resetChance)) {
			gainTweak(source.player, price);
			pendingReset.current = { source, price };
		}
		return true;
	};

	const payAbility = (source: Combatant, ability: BattleAbility, bet?: number, copied?: Skill) => {
		const persona = readPersona(source);
		const turn = phaseRef.current;
		if (!persona || source.player !== activePlayer || persona.currentHp <= 0 || persona.inert || persona.kit.stunTurns > 0) return false;
		if (ability === "ultimate" && persona.kit.mushTurn === turn) return false;
		const skill = copied ?? skillAt(persona, ability);
		if (!skill || cheersSpent(persona.kit, skill, turn)) return false;
		const cost = abilityCost(persona, ability, turn, skill);
		const price = bet ?? cost;
		const eyes = eyeCost(skill) ? cost : 0;
		const tweak = (eyes ? 0 : price) + Number(Boolean(copied));
		if (price < cost || persona.kit.eyes < eyes || !payAbilityCost(source, tweak, persona.kit.resetChance)) return false;
		if (eyes) updateKit(source, (kit) => ({ ...kit, eyes: kit.eyes - eyes }));
		if (skill.id === "samuel" && skill.kind === "ability2" && persona.kit.mushTurn === turn) {
			updateKit(source, (kit) => ({ ...kit, mushCheersUsed: true }));
		}
		return true;
	};

	const chooseCombatTarget = (source: Combatant, scope: "opponent" | "ally" | "any", resolve: (target: Combatant) => void, { required = false, attack = false, heal = false, actionName, filter }: { required?: boolean; attack?: boolean; heal?: boolean; actionName?: string; filter?: (target: Combatant) => boolean } = {}) => {
		const tunnel = attack ? tunnelTarget(source) : undefined;
		const prompts = content.playtest;
		const prompt = tunnel
			? replaceTokens(prompts.forcedTargetPrompt, { name: displayName(tunnel.personaId) })
			: scope === "opponent"
				? prompts.targetPrompt
				: scope === "ally"
					? actionName ? tr("Choose an ally", "Choisissez un allié") : prompts.healAllyPrompt
					: heal
						? prompts.healPrompt
						: prompts.anyTargetPrompt;
		const allows = (target: Combatant, hp: number) => {
			if (hp <= 0 || isHidden(target)) return false;
			if (filter && !filter(target)) return false;
			if (tunnel) return target.player === tunnel.player && target.personaId === tunnel.personaId;
			return scope === "any" || (scope === "ally" ? target.player === source.player : target.player !== source.player);
		};
		if (![...livingTeam(0), ...livingTeam(1)].some((target) => allows(target, readPersona(target)?.currentHp ?? 0))) return;
		setOpenPlayerPanel(null);
		setHoveredBattleTarget(null);
		setPendingAction({ kind: "kit-target", prompt: actionName ? `${actionName} · ${prompt}` : prompt, allows, resolve, required });
	};

	const rollCombatDice = (title: string, description: string, count: number, resolve: CombatRoll["resolve"], showDamage = true, damageMultiplier = 1) => {
		setCombatRoll({ id: ++combatRollId.current, title, description, count, resolve, showDamage, damageMultiplier });
	};

	const doubleTooFar = () => setTooFarBonus((bonus) => Math.min(4, bonus * 2));

	const setInert = (source: Combatant) => {
		const card = readPersona(source);
		if (!card || card.inert) return;
		if (card.currentHp > 0) doubleTooFar();
		updatePersona(source, (persona) => ({ ...persona, inert: true, kit: { ...persona.kit, deathReaction: false } }));
		syncDeckSlots(source.player);
	};

	const updateReactionDeck = (player: PlayerIndex, update: (deck: ReactionDeck) => ReactionDeck) => {
		setReactionDecks((current) => (player === 0 ? [update(current[0]), current[1]] : [current[0], update(current[1])]));
	};

	const syncDeckSlots = (player: PlayerIndex) => {
		const active = livingTeam(player).map(readPersona).filter((card) => card && !card.inert);
		const capacity = active.some((card) => passiveOf(card) === "yan") ? 3 : 2;
		updateReactionDeck(player, (deck) => {
			if (deck.slots.length === capacity) return deck;
			const held = deck.slots.filter((card) => card !== null);
			return {
				...deck,
				slots: Array.from({ length: capacity }, (_, index) => held[index] ?? null),
				discards: deck.discards + Math.max(0, held.length - capacity),
			};
		});
		const count = objectCapacity(active.some((card) => passiveOf(card) === "marion"));
		if (liveObjects.current[player].length === count) return;
		setBattleObjects((current) => {
			const next: BattleObjects = [...current];
			next[player] = Array.from({ length: count }, (_, index) => current[player][index] ?? null);
			return next;
		});
	};

	const replaceSkill = (target: Combatant, slot: SkillSlot, replacement: Skill | null) => {
		const card = readPersona(target);
		updateKit(target, (kit) => {
			if (slot !== "passive") return { ...kit, edits: { ...kit.edits, [slot]: replacement } };
			const defaults = createKitState(replacement?.id ?? "");
			return {
				...kit,
				edits: { ...kit.edits, passive: replacement },
				risingCrit: defaults.risingCrit,
				resetChance: defaults.resetChance,
				belowHalf: replacement?.id === "tom" && Boolean(card && card.currentHp <= card.maxHp / 2),
				reflectTurn: 0,
				casinoTurn: 0,
				jackpotUntilPhase: 0,
				mentorHitTurn: 0,
				tunnelTurn: passiveOf(card) === "etiglad" ? 0 : kit.tunnelTurn,
				credits: kit.credits || defaults.credits,
			};
		});
		if (slot === "passive") syncDeckSlots(target.player);
	};

	const drawnCount = drawNotice[0] + drawNotice[1];
	useEffect(() => {
		if (!drawnCount) return;
		const timer = window.setTimeout(() => setDrawNotice([0, 0]), 2450);
		return () => window.clearTimeout(timer);
	}, [drawnCount, turnNumber]);

	const takeReactions = (player: PlayerIndex, count: number, store: boolean) => {
		const { deck, cards } = drawReactions(liveReactions.current[player], count, store);
		if (cards.length) updateReactionDeck(player, () => deck);
		return cards;
	};

	const revealReaction = (player: PlayerIndex, card: ReactionCard) => {
		const played = { player, card, key: ++reactionSerial.current };
		setReactionQueue((queue) => [...queue, played]);
	};

	const consumeReaction = (player: PlayerIndex, slot: number, card: ReactionCard) => {
		if (liveReactions.current[player].slots[slot] !== card) return false;
		updateReactionDeck(player, (deck) => discardReaction(deck, slot));
		revealReaction(player, card);
		return true;
	};

	const tryTransformation = (target: Combatant) => {
		const { player, personaId } = target;
		const slots = liveReactions.current[player].slots;
		const slot = slots.findIndex((card) => card?.effect === "transform");
		const card = slots[slot];
		if (!card || reactionsBlocked(player) || passiveOf(readPersona(target)) === "jad") return;
		const inPlay = new Set(liveTeams.current?.flat().map((entry) => entry.id));
		const pool = content.personas.filter((entry) => !entry.placeholder && !inPlay.has(entry.id) && Number(entry.health) > 0);
		if (!pool.length || !consumeReaction(player, slot, card)) return;
		const replacement = pool[rollInteger(0, pool.length - 1)];
		delete jesusUltimateRef.current[`${player}:${personaId}`];
		updatePersona(target, () => spawnBattlePersona(replacement));
		syncDeckSlots(player);
	};

	const reactionOptions = (player: PlayerIndex, card: ReactionCard, slot?: number): CombatChoice["options"] => {
		const immediate = slot === undefined;
		const details = content.bestiary.cards[card.id];
		const opponent = opponentOf(player);
		const susceptible = (target: Combatant) => passiveOf(readPersona(target)) !== "jad";
		const team = (side: PlayerIndex) => livingTeam(side).filter(susceptible);
		const finish = () => {
			if (immediate) setImmediateCards((queue) => queue.slice(1));
		};
		const commit = () => {
			if (immediate) {
				revealReaction(player, card);
				finish();
				return true;
			}
			if (slot === undefined || reactionsBlocked(player) || player !== activePlayer) return false;
			if (card.effect === "cigar" && !spendTweak(player, 1)) return false;
			return consumeReaction(player, slot, card);
		};
		const play = (label: string, action: () => void, disabled = false) => ({
			label, disabled, choose: () => { if (commit()) action(); },
		});
		const stun = (target: Combatant) => {
			updateKit(target, (kit) => ({ ...kit, stunTurns: Math.max(1, kit.stunTurns) }));
		};
		const eligible = (target: Combatant) => {
			const persona = readPersona(target);
			return card.effect === "reactivate" ? Boolean(persona && canReactivate(persona, phaseRef.current)) : susceptible(target);
		};
		const targeted = (label: string, apply: (target: Combatant) => void, friendlyOnly = false) => ({
			label,
			disabled: !field().some((target) => (!friendlyOnly || target.player === player) && canTarget(target) && eligible(target)),
			choose: () => {
				setCombatChoice(null);
				chooseCombatTarget({ player, personaId: "" }, friendlyOnly ? "ally" : "any", (target) => {
					if (commit()) apply(target);
				}, { required: immediate, filter: eligible, actionName: details.name + " · " + label });
			},
		});
		const restore = (amount: number) => targeted(tr("Heal", "Soigner") + " · " + amount, (target) => healPersona(target, amount));
		switch (card.effect) {
			case "heal": return [restore(20)];
			case "gain": return [play("+2 Tweak", () => gainTweak(player, 2))];
			case "choice": return [
				targeted(tr("Damage", "Dégâts") + " · 25", (target) => {
					const lost = damagePersona(target.player, target.personaId, 25, { label: details.name });
					if (lost > 0 && target.player !== player) dealtDirectDamage.current[player] = true;
				}),
				restore(25),
			];
			case "cigar": return [restore(50)];
			case "stun": return [targeted(tr("Stun", "Étourdir"), stun)];
			case "tunnel": return [targeted("Tunnel", (target) => updateKit(target, (kit) => ({
				...kit, tunnelTurn: phaseRef.current + Number(activePlayer === player),
			})), true)];
			case "duoHeal": return [play(tr("Heal Duo", "Soigner le Duo"), () => team(player).forEach((target) => healPersona(target, 20)), !team(player).length)];
			case "duoStun": return [play(tr("Stun opponents", "Étourdir les adversaires"), () => team(opponent).forEach(stun), !team(opponent).length)];
			case "steal": {
				const steal = liveTweak.current[opponent] >= 2;
				return [play(steal ? tr("Steal 2 Tweak", "Voler 2 Tweak") : tr("Heal Duo · +2 Tweak", "Soigner le Duo · +2 Tweak"), () => {
					if (steal) gainTweak(opponent, -2);
					else team(player).forEach((target) => healPersona(target, 40));
					gainTweak(player, 2);
				})];
			}
			case "reactivate": return [targeted(tr("Reactivate", "Réactiver"), (target) => {
				updatePersona(target, (persona) => ({ ...persona, inert: false }));
				syncDeckSlots(target.player);
			})];
			case "transform": return [];
		}
	};

	const inspectReaction = (player: PlayerIndex, card: ReactionCard, slot?: number) => {
		const immediate = slot === undefined;
		const details = content.bestiary.cards[card.id];
		const options = reactionOptions(player, card, slot);
		const blocked = reactionsBlocked(player);
		const passive = card.effect === "transform";
		const unaffordable = !immediate && card.effect === "cigar" && liveTweak.current[player] < 1;
		const reason = blocked ? tr("Gabriel blocks Reactions.", "Gabriel bloque les Réactions.")
			: passive ? tr("Activates automatically on death.", "Se déclenche automatiquement à la mort.")
			: !immediate && player !== activePlayer ? tr("Play on your Duo’s phase.", "À jouer pendant la phase de votre Duo.")
			: unaffordable ? tr("Requires 1 Tweak.", "Nécessite 1 Tweak.")
			: options.every((entry) => entry.disabled) ? tr("No eligible target.", "Aucune cible admissible.")
			: "";
		setOpenPlayerPanel(null);
		setCombatChoice({
			title: details.name,
			description: [details.description, reason].filter(Boolean).join(" "),
			options: reason ? [] : options,
			mandatory: immediate && !reason,
			onCancel: immediate ? () => setImmediateCards((queue) => queue.slice(1)) : undefined,
		});
	};


	const resolveBet = (source: Combatant, turn: number) => {
		const jesus = readPersona(source);
		if (!jesus || jesus.currentHp <= 0 || jesus.currentHp * 4 > jesus.maxHp) return;
		const roll = rollHiddenD6();
		const { player, personaId } = source;
		const ally = livingTeam(player).find((target) => target.personaId !== personaId);
		const label = `Bet · ${roll}`;
		updateKit(source, (kit) => ({
			...kit,
			casinoRoll: roll,
			casinoTurn: turn,
			// Two opposing phases, with the caster's next phase between them.
			jackpotUntilPhase: roll === 6 ? turn + 3 : kit.jackpotUntilPhase,
		}));
		switch (roll) {
			case 1:
				damagePersona(player, personaId, jesus.currentHp - 1, { bypassImmunity: true, label });
				break;
			case 2:
				if (ally) damagePersona(player, ally.personaId, rollInteger(1, 35), { source, effect: true, label });
				else showCombatImpact(player, personaId, 0, "miss", label);
				break;
			case 3:
				gainTweak(player, 1);
				showCombatImpact(player, personaId, 1, "tweak", label);
				break;
			case 5:
				healPersona(source, 50, false, label);
				if (ally) healPersona(ally, 50, false, label);
				break;
		}
	};

	const resolveTurnObjects = (player: PlayerIndex) => {
		const objects = liveObjects.current[player];
		if (objects.includes("tooFar")) gainTweak(player, bonusRef.current);
		if (objects.includes("chalet") && rollChance(0.05)) {
			gainTweak(player, 10);
			const owner = livingTeam(player)[0];
			if (owner) showCombatImpact(player, owner.personaId, 10, "tweak", content.bestiary.cards.chalet.name);
		}
		if (objects.includes("chezParee") && rollChance(0.05)) {
			const injured = liveTeams.current?.[player].filter((card) => card.currentHp > 0 && card.currentHp < card.maxHp);
			if (injured?.length) {
				const card = injured[rollInteger(0, injured.length - 1)];
				healPersona({ player, personaId: card.id }, card.maxHp, false, content.bestiary.cards.chezParee.name);
			}
		}
	};

	const runTurnStart = (player: PlayerIndex) => {
		const turn = phaseRef.current;
		const round = Math.ceil(turn / 2);
		for (const side of [0, 1] as const) {
			for (const persona of liveTeams.current?.[side] ?? []) {
				const target = { player: side, personaId: persona.id };
				if (player === 0 && passiveOf(persona) === "kenny" && persona.currentHp > 0 && !persona.inert) {
					const reflectTurn = rollChance(0.33) ? turn + 1 : 0;
					updateKit(target, (kit) => ({ ...kit, reflectTurn }));
				}
				if (passiveOf(persona) === "samuel" && persona.currentHp === 0 && persona.kit.revivalTurn === turn) reviveSamuel(target);
				if (passiveOf(persona) === "seb" && player === 0 && round > 1 && persona.currentHp > 0 && !persona.inert) {
					updateKit(target, (kit) => ({ ...kit, risingCrit: Math.min(100, kit.risingCrit + 1) }));
				}
			}
		}
		resolveTurnObjects(player);
		if (round >= 20) {
			const damage = 20 + (round - 20) * 10;
			for (const { personaId } of livingTeam(player)) {
				damagePersona(player, personaId, damage, { label: replaceTokens(content.playtest.turn, { turn: round }) });
			}
		}
		for (const target of livingTeam(player)) {
			if (readPersona(target)?.inert) continue;
			if (passiveOf(readPersona(target)) === "jesus") resolveBet(target, turn);
			if (passiveOf(readPersona(target)) === "xi") updateKit(target, (kit) => ({ ...kit, credits: kit.credits + 10 }));
			if (passiveOf(readPersona(target)) === "paul") healPersona(target, 15);
			if (passiveOf(readPersona(target)) === "antoine") {
				const extra = rollInteger(0, 3);
				gainTweak(player, extra);
				updateKit(target, (kit) => ({ ...kit, grindBonus: extra }));
			}
			if (passiveOf(readPersona(target)) === "etiglad" && rollChance(0.25)) {
				updateKit(target, (kit) => ({ ...kit, tunnelTurn: turn + 1 }));
			}
		}
	};

	const samuelCoin = (source: Combatant, target: Combatant, commit?: () => boolean) => {
		const boosted = readPersona(source)?.kit.mushTurn === phaseRef.current;
		const strike = () => {
			if (!commit) return true;
			if (!commit()) return false;
			attackTarget(source, target, 20);
			return (readPersona(source)?.currentHp ?? 0) > 0;
		};
		setCombatChoice({
			title: abilityName("samuel", "ability2"),
			description: !commit ? tr("Heads! Flip again?", "Pile ! Relancer la pièce ?") : tr("Deal 20 damage. Flip a coin for the extra effect?", "Infligez 20 dégâts. Lancer une pièce pour l’effet supplémentaire ?"),
			options: [
				...(commit ? [{ label: tr("20 damage only", "20 dégâts seulement"), choose: strike }] : []),
				{
					label: tr("Flip coin", "Lancer la pièce"),
					choose: () => {
						if (!strike()) return;
						if (rollChance(0.5)) {
							attackTarget(source, target, boosted ? 20 : 40);
							if (boosted && (readPersona(target)?.currentHp ?? 0) > 0) samuelCoin(source, target);
						} else damagePersona(source.player, source.personaId, 20, { bypassImmunity: true, label: tr("Tails", "Face") });
					},
				},
			],
		});
	};

	const changeAbilityCost = (target: Combatant, ability: BattleAbility, change: number) => {
		updateKit(target, (kit) => ({ ...kit, costChanges: { ...kit.costChanges, [ability]: kit.costChanges[ability] + change } }));
	};

	const finishLastStand = (source: Combatant) => {
		updateKit(source, (kit) => ({ ...kit, deathReaction: false }));
	};

	const samuraiSlash = (source: Combatant, final: boolean, commit = () => payAbility(source, "ability2")) => {
		chooseCombatTarget(source, "opponent", (target) => {
			if (!final && !commit()) return;
			const victim = tunnelTarget(source) ?? target;
			damagePersona(victim.player, victim.personaId, 50, { source, impactKind: "slash" });
			if (final) {
				finishLastStand(source);
			} else if ((readPersona(source)?.currentHp ?? 0) > 0) {
				updateKit(source, (kit) => ({
					...kit,
					samuraiTarget: victim.personaId,
					samuraiUntil: phaseRef.current + 2,
				}));
			}
		}, { attack: true, required: final, actionName: abilityName("seb", "ability2") });
	};

	const katanaChoice = (source: Combatant, final: boolean, commit = () => payAbility(source, "ability1")): CombatChoice => {
		const opponent = opponentOf(source.player);
		const targets = livingTeam(opponent);
		const title = abilityName("seb", final ? "ultimate" : "ability1");
		const strike = (first: Combatant, second: Combatant) => {
			if (!final && !commit()) return;
			const hit = (target: Combatant) => first === second
				? attackTarget(source, target, 20)
				: damagePersona(target.player, target.personaId, 20, { source });
			hit(first);
			scheduleDamageTick(240, () => {
				if ((readPersona(second)?.currentHp ?? 0) > 0) hit(second);
				if (!final) return;
				if (livingTeam(opponent).some(canTarget)) samuraiSlash(source, true);
				else finishLastStand(source);
			});
		};
		const options: CombatChoice["options"] = [];
		const damage = final ? 40 : 20;
		if (targets.length) {
			options.push({
				label: tr(`Concentrated · 2 × ${damage}`, `Frappe concentrée · 2 × ${damage}`),
				choose: () => chooseCombatTarget(source, "opponent", (target) => strike(target, target), { attack: true, required: final, actionName: abilityName("seb", "ability1") }),
			});
			if (targets.length === 2) {
				options.push({ label: tr(`Split · ${damage} each`, `Frappe divisée · ${damage} chacun`), choose: () => strike(targets[0], targets[1]) });
			}
		}
		return {
			title,
			onCancel: final ? () => finishLastStand(source) : undefined,
			description: final ? `${abilityName("seb", "ability1")} → ${abilityName("seb", "ability2")} · ${tr("Double damage", "Dégâts doublés")}` : undefined,
			options,
		};
	};

	const editField = (source: Combatant, redraw: boolean, commit: () => boolean) => {
		const opponent = opponentOf(source.player);
		const title = abilityName(redraw ? "gabriel" : "marion", redraw ? "ultimate" : "ability2");
		const others = field().filter((target) => !sameCard(target, source) && !isHidden(target));
		const available = (target: Combatant, slot: SkillSlot) => {
			const card = readPersona(target);
			return card && skillAt(card, slot);
		};
		const apply = (target: Combatant, slot: SkillSlot, replacement: Skill | null) => {
			if (!canTarget(target) || !commit()) return;
			replaceSkill(target, slot, replacement);
			if (redraw) {
				updateKit(source, (kit) => ({ ...kit, reversed: true }));
			} else updateKit(source, (kit) => ({ ...kit, stunTurns: Math.max(1, kit.stunTurns) }));
		};
		const slots: SkillSlot[] = ["passive", "ability1", "ability2", ...(redraw ? ["ultimate" as const] : [])];
		const compatible = (slot: SkillSlot): SkillSlot[] => slot === "ability1" || slot === "ability2" ? ["ability1", "ability2"] : [slot];
		const replacements = (target: Combatant, slot: SkillSlot): CombatChoice["options"] =>
			others.filter((donor) => !sameCard(target, donor)).flatMap((donor) =>
				compatible(slot).flatMap((kind) => {
					const skill = available(donor, kind);
					const current = available(target, slot);
					if (!skill || (skill.id === current?.id && skill.kind === current.kind)) return [];
					return [{
						label: displayName(donor.personaId) + " · " + skillName(skill),
						choose: () => apply(target, slot, skill),
					}];
				}),
			);
		const optionsFor = (target: Combatant) => slots.flatMap((slot) => {
			const skill = available(target, slot);
			const options = redraw ? replacements(target, slot) : [];
			if (redraw ? !options.length : !skill) return [];
			const category = content.personas.find((card) => card.id === target.personaId)?.abilities.find((entry) => entry.kind === slot)?.label;
			const label = category + " · " + (skill ? skillName(skill) : tr("Removed", "Supprimée"));
			return [{
				label,
				choose: () => {
					if (!redraw) apply(target, slot, null);
					else setCombatChoice({ title: label, description: tr("Choose a replacement to copy.", "Choisissez la capacité à copier."), options });
				},
			}];
		});
		const eligible = (target: Combatant) => !sameCard(source, target) && !isHidden(target) && (redraw || target.player === opponent) && optionsFor(target).length > 0;
		if (!others.some(eligible)) {
			setCombatChoice({ title, description: tr("No eligible Persona.", "Aucune Persona admissible."), options: [] });
			return;
		}
		chooseCombatTarget(source, redraw ? "any" : "opponent", (target) => {
			setCombatChoice({
				title: displayName(target.personaId),
				description: redraw ? tr("Choose a slot to redraw.", "Choisissez une capacité à redessiner.") : tr("Remove one effect. The caster is stunned for one turn.", "Supprimez un effet. Le lanceur est étourdi pendant un tour."),
				options: optionsFor(target),
			});
		}, { actionName: title, filter: eligible });
	};

	const mimicMenu = (source: Combatant, slot: BattleAbility, actor: BattlePersona) => {
		const deck = liveReactions.current[source.player];
		const canDraw = deck.remaining > 0 || deck.discards > 0;
		const options: CombatChoice["options"] = [];
		for (const donor of field()) {
			if (sameCard(source, donor) || isHidden(donor)) continue;
			const card = readPersona(donor);
			if (!card) continue;
			for (const kind of ["ability1", "ability2"] as const) {
				const skill = skillAt(card, kind);
				if (!skill || (skill.id === "jad" && skill.kind === "ability1")) continue;
				const amount = abilityCost(actor, slot, phaseRef.current, skill);
				const eyes = eyeCost(skill) ? amount : 0;
				const tweak = eyes ? 1 : amount + 1;
				options.push({
					label: displayName(card.id) + " · " + skillName(skill) + " · " + tweak + " Tweak" + (eyes ? " + " + eyes + " " + content.ui.eyes : ""),
					disabled: cheersSpent(actor.kit, skill, phaseRef.current) || !canAffordPressure(skill, actor) || liveTweak.current[source.player] < tweak || actor.kit.eyes < eyes || (skill.id === "gabriel" && skill.kind === "ability2" && !canDraw),
					choose: () => requestKitAbility(source, slot, { skill, amount }),
				});
			}
		}
		setCombatChoice({ title: abilityName("jad", "ability1"), description: tr("Copy an ability for its cost plus 1 Tweak.", "Copiez une capacité pour son coût plus 1 Tweak."), options });
	};

	const requestKitAbility = (source: Combatant, slot: BattleAbility, mimic?: { skill: Skill; amount: number }): void => {
		setOpenPlayerPanel(null);
		const acting = readPersona(source);
		if (!acting) return;
		const effect = mimic?.skill ?? skillAt(acting, slot);
		if (!effect || effect.kind === "passive") return;
		const ability = effect.kind;
		const title = abilityName(effect.id, ability);
		const first = ability === "ability1";
		const opponent = opponentOf(source.player);
		const pick = (scope: "opponent" | "any", resolve: (target: Combatant) => void, attack = true) => chooseCombatTarget(source, scope, resolve, { attack });
		const cards = livingTeam(opponent);

		const commit = (bet?: number) => payAbility(source, slot, bet ?? mimic?.amount, mimic?.skill);
		switch (effect.id) {
			case "kenny":
				if (first) {
					pick("any", (target) => {
						if (!commit()) return;
						attackTarget(source, target, 40);
						damagePersona(source.player, source.personaId, 10, { bypassImmunity: true, label: title });
					});
				} else {
					pick("opponent", (target) => {
						const enemy = readPersona(target);
						if (!enemy || !canAffordPressure(effect, acting) || !commit()) return;
						const hp = pressureCost(acting);
						updatePersona(source, (card) => ({ ...card, currentHp: card.currentHp - hp }));
						queueDamageTrail(source.player, source.personaId);
						showCombatImpact(source.player, source.personaId, hp, "damage", title);
						attackTarget(source, target, Math.round(enemy.maxHp * 0.1));
					});
				}
				break;
			case "jesus":
				if (!first) {
					requestJesusAbilityTwo(source.player, acting, commit);
					break;
				}
				requestJesusAbilityOne(source.player, acting, commit);
				break;
			case "victor":
				if (!first) {
					requestVictorAbilityTwo(source.player, acting, commit);
					break;
				}
				pick("any", (target) => {
					if (!commit()) return;
					attackTarget(source, target, 15);
					applyBurns(target.player, target.personaId, 3);
				});
				break;
			case "jad":
				if (first) mimicMenu(source, slot, acting);
				else if (commit()) updateKit(source, (kit) => ({ ...kit, vapeTurn: phaseRef.current + 1 }));
				break;
			case "marion":
				if (first) {
					pick("any", (target) => {
						if (commit()) attackTarget(source, target, 20 + 20 * acting.kit.lureEliminations);
					});
				} else editField(source, false, commit);
				break;
			case "gabriel":
				if (first) {
					if (!commit()) return;
					const enemies = liveTeams.current?.[opponent] ?? [];
					const hits = [20, acting.kit.eyes * 5];
					if (acting.kit.reversed) hits.reverse();
					enemies.forEach((card, index) => {
						if (card.currentHp > 0 && hits[index] > 0) damagePersona(opponent, card.id, hits[index], { source, label: title });
					});
				} else {
					if (!commit()) return;
					const [drawn] = takeReactions(source.player, 1, false);
					const gained = eyesByRarity[drawn.rarity];
					updateKit(source, (kit) => ({ ...kit, eyes: kit.eyes + gained }));
					showCombatImpact(source.player, source.personaId, gained, "tweak", content.ui.eyes);
				}
				break;
			case "seb":
				if (first) setCombatChoice(katanaChoice(source, false, commit));
				else samuraiSlash(source, false, commit);
				break;
			case "oscar": {
				if (!first) {
					pick("any", (target) => {
						if (!commit()) return;
						attackTarget(source, target, 50);
						if (rollChance(0.5)) {
							updateKit(source, (kit) => ({ ...kit, tunnelTurn: phaseRef.current + 1 }));
						}
					});
					break;
				}
				chooseCombatTarget(source, "ally", (target) => {
					if (!commit()) return;
					const count = acting.kit.healDice;
					rollCombatDice(title, tr("Heal the selected Persona by the total.", "Rendez à la Persona ciblée autant de PV que la somme des dés."), count, ({ total }) => {
						healPersona(target, total, false, title);
						updateKit(source, (kit) => ({ ...kit, healDice: kit.healDice + 1 }));
					}, false);
				}, { heal: true });
				break;
			}
			case "antoine": {
				if (first) {
					const partner = gymPartner(liveTeams.current?.[source.player] ?? []);
					if (!partner || !commit()) return;
					const target = { player: source.player, personaId: partner.id };
					updateKit(target, (kit) => ({ ...kit, gymCritPercent: Math.min(100, kit.gymCritPercent + 5) }));
				} else if (commit()) {
					updateKit(source, (kit) => ({ ...kit, tunnelTurn: phaseRef.current + 1 }));
				}
				break;
			}
			case "etiglad": {
				if (first) {
					if (!cards.length) return;
					pick("opponent", (target) => {
						if (commit()) attackTarget(source, target, rollInteger(10, 60));
					});
				} else {
					pick("any", (target) => {
						if (!commit()) return;
						const duration = Math.max(readPersona(target)?.kit.stunTurns ?? 0, rollInteger(1, 2));
						updateKit(target, (kit) => ({ ...kit, stunTurns: duration }));
						showCombatImpact(target.player, target.personaId, duration, "immune", tr("Stun", "Étourdi"));
					});
				}
				break;
			}
			case "andrei": {
				if (!cards.length) return;
				if (first) {
					if (!commit()) return;
					const heads = rollChance(0.5);
					const slot = heads ? 0 : 1;
					const face = heads ? tr("Heads · Left", "Pile · Gauche") : tr("Tails · Right", "Face · Droite");
					const card = liveTeams.current?.[opponent][slot];
					if (!card) return;
					const damage = 25;
					const forced = tunnelTarget(source);
					if (!forced && card.currentHp === 0) {
						showCombatImpact(opponent, card.id, damage, "miss", `${face} · ${content.playtest.miss}`);
						return;
					}
					const target = forced ?? { player: opponent, personaId: card.id };
					damagePersona(target.player, target.personaId, damage, {
						source,
						label: face,
					});
				} else {
					if (!commit()) return;
					scheduleRandomHits(source, rollHiddenD6(), (target) => {
						const friendly = target.player === source.player;
						const dealt = damagePersona(target.player, target.personaId, friendly ? 10 : 20, { source, label: title });
						if (friendly && dealt > 0) gainTweak(source.player, 1);
					});
				}
				break;
			}
			case "yan": {
				if (!cards.length) return;
				if (first) {
					const damage = Math.round((acting.maxHp - acting.currentHp) / 2);
					pick("opponent", (target) => {
						if (!commit()) return;
						if (damage === 0) showCombatImpact(target.player, target.personaId, 0, "damage", title);
						else attackTarget(source, target, damage);
					});
					break;
				}
				const rage = (target?: Combatant) => {
					if (!commit()) return;
					if (target) attackTarget(source, target, 30);
					else damageTeam(opponent, 20, source);
					updateKit(source, (kit) => ({ ...kit, tunnelTurn: phaseRef.current + 1 }));
				};
				setCombatChoice({
					title,
					description: tr("Choose an attack. Yan gains Tunnel for the opponent’s next turn.", "Choisissez une attaque. Yan gagne Tunnel pour le prochain tour adverse."),
					options: [
						{ label: tr("20 to both opponents", "20 aux deux adversaires"), choose: () => rage() },
						{ label: tr("30 to one Persona", "30 à une Persona"), choose: () => pick("any", rage) },
					],
				});
				break;
			}
			case "xi":
				if (!cards.length) return;
				pick("opponent", (target) => {
					if (!commit()) return;
					if (first) attackTarget(source, target, 10);
					else
						rollCombatDice(title, tr("Xi and her ally each recover as much HP as the target loses.", "Xi et son allié récupèrent chacun autant de PV que la cible en perd."), 6, ({ total }) => {
							const damage = attackTarget(source, target, total);
							for (const ally of livingTeam(source.player)) healPersona(ally, damage);
						});
				});
				break;
			case "fred":
				if (!first) {
					pick("any", (target) => {
						if (!commit()) return;
						attackTarget(source, target, Math.floor(Math.random() * 90) + 1);
					});
					break;
				}
				if (cards.length) {
				const min = mimic?.amount ?? abilityCost(acting, slot, phaseRef.current);
					setCombatRange({
						title,
						min,
						max: liveTweak.current[source.player] - Number(Boolean(mimic)),

						label: content.ui.tweak,
						description: tr("Roll 4 dice at the minimum bet. Each extra Tweak adds 2 dice.", "Lancez 4 dés à la mise minimale. Chaque Tweak supplémentaire ajoute 2 dés."),
						confirm: (bet) => {
							if (!commit(bet)) return;
							rollCombatDice(title, tr("One random opposing Persona takes the total.", "Une Persona adverse aléatoire subit le total."), 4 + 2 * (bet - min), ({ total }) => {
								const targets = livingTeam(opponent);
								const target = targets[Math.floor(Math.random() * targets.length)];
								if (!target) return;
								attackTarget(source, target, total);
							});
						},
					});
				}
				break;
			case "charbel":
				if (first) {
					pick("opponent", (target) => {
						if (!commit()) return;
						const a = rollHiddenD6();
						const b = rollHiddenD6();
						attackTarget(source, target, Math.max(a, b) * 10);
						damagePersona(source.player, source.personaId, Math.min(a, b) * 10, { bypassImmunity: true });
					});
				} else {
					if (!commit()) break;
					for (const ally of livingTeam(source.player)) {
						updateKit(ally, (kit) => ({ ...kit, attackBonusPercent: kit.attackBonusPercent + 20 }));
					}
				}
				break;
			case "tom":
				if (first) {
					if (!cards.length || !commit()) break;
					cards.forEach((target) => {
						damagePersona(target.player, target.personaId, 25, { source, critical: rollAttackCrit(source, 25) });
					});
				} else if (cards.length)
					pick(
						"opponent",
						(target) => {
							setCombatChoice({
								title,
								description: tr("Choose an ability to increase its cost by 1 Tweak.", "Choisissez une capacité dont le coût augmente de 1 Tweak."),
								options: [
									...battleAbilities.map((which) => ({
										label: abilityName(target.personaId, which),
										choose: () => {
											if (commit()) changeAbilityCost(target, which, 1);
										},
									})),
								],
							});
						},
						false,
					);
				break;
			case "samuel":
				if (!first && !cards.length) return;
				pick(first ? "any" : "opponent", (target) => {
					if (!first) {
						samuelCoin(source, target, commit);
						return;
					}
					if (!commit()) return;
					const sam = readPersona(source);
					if (!sam) return;
					const boosted = sam.kit.mushTurn === phaseRef.current;
					updateKit(source, (kit) => ({ ...kit, mathUses: kit.mathUses + 1, mushMathUses: kit.mushMathUses + Number(boosted) }));
					const dealt = attackTarget(source, target, (sam.kit.mathUses + 1) * 5);
					if (boosted && sam.kit.mushMathUses > 0) damagePersona(source.player, source.personaId, dealt * 2, { bypassImmunity: true });
				});
				break;
			case "paul":
				if (!commit()) break;
				if (first) {
					damageTeam(opponent, 15, source);
					takeReactions(opponent, 1, false);
				} else
					updateKit(source, (kit) => ({
						...kit,
						tunnelTurn: phaseRef.current + 1,
						costChanges: { ...kit.costChanges, [slot]: kit.costChanges[slot] + 1 },
					}));
				break;
		}
	};

	const yanRevivalTarget = (source: Combatant) =>
		liveTeams.current?.[source.player].find((persona) => persona.id !== source.personaId && persona.currentHp === 0);

	const resolveKitUltimate = (source: Combatant, fromDeath = false, protection?: Combatant) => {
		const acting = readPersona(source);
		if (!acting || acting.inert || acting.kit.cigKingUsed) return;
		const ultimateId = skillAt(acting, "ultimate")?.id;
		if (!ultimateId) return;
		const ally = livingTeam(source.player).find((target) => target.personaId !== source.personaId);
		if (ultimateId === "oscar" && (!ally || !readPersona(ally)?.inert)) return;
		const fallenAlly = ultimateId === "yan" ? yanRevivalTarget(source) : undefined;
		if (ultimateId === "yan" && (!fallenAlly || !liveObjects.current[source.player].some(Boolean))) return;
		const commitUltimate = () => {
			if (!fromDeath) return payAbility(source, "ultimate");
			if (!acting.kit.deathReaction || (ultimateId !== "paul" && ultimateId !== "xi")) return false;
			if (!payAbilityCost(source, abilityCost(acting, "ultimate", phaseRef.current), acting.kit.resetChance)) return false;
			updateKit(source, (kit) => ({ ...kit, deathReaction: false }));
			return true;
		};
		if (ultimateId === "gabriel") {
			editField(source, true, commitUltimate);
			return;
		}
		if (ultimateId !== "xi" && !commitUltimate()) return;

		const title = abilityName(ultimateId, "ultimate");
		const opponent = opponentOf(source.player);
		switch (ultimateId) {
			case "jad":
				resolveGrape(source);
				break;
			case "marion":
				for (const target of livingTeam(opponent)) {
					const enemy = readPersona(target);
					if (enemy) damagePersona(target.player, target.personaId, 30 + Math.round(enemy.currentHp / 4), { source, label: title });
				}
				setInert(source);
				break;
			case "kenny": {
				if (protection && protection.player === source.player && liveObjects.current[opponent].includes("tenacity")) {
					updateKit(protection, (kit) => ({ ...kit, copiedTenacityTurn: phaseRef.current }));
				}
				const missingHp = acting.maxHp - acting.currentHp;
				damageTeam(opponent, 50 + Math.round(missingHp * 0.2), source);
				setInert(source);
				break;
			}
			case "oscar":
				if (!ally) return;
				updatePersona(ally, (card) => ({
					...card,
					inert: false,
					kit: { ...card.kit, stunTurns: 0 },
				}));
				syncDeckSlots(ally.player);
				setInert(source);
				break;
			case "antoine": {
				scheduleRandomHits(source, 6, (target, hit) => {
					const label = `${title} · ${hit}/6`;
					if (target.player === source.player) healPersona(target, 50, false, label);
					else damagePersona(target.player, target.personaId, 50, { source, label });
					if (hit === 6) setInert(source);
				});
				break;
			}
			case "etiglad": {
				const stacks = Math.ceil(phaseRef.current / 2);
				const targets = livingTeam(opponent);
				for (const target of targets) {
					damagePersona(target.player, target.personaId, 20, { source, label: title });
					if (!readPersona(target)?.currentHp) continue;
					const stunDuration = rollInteger(1, 3);
					updateKit(target, (kit) => ({
						...kit,
						stunTurns: Math.max(kit.stunTurns, stunDuration),
						poison: { id: kit.poison?.id ?? ++statusSequenceRef.current, stacks, turnsRemaining: 5 },
					}));
				}
				setInert(source);
				break;
			}
			case "andrei": {
				const turn = Math.ceil(phaseRef.current / 2);
				const targets = [...livingTeam(opponent), ...livingTeam(source.player).filter((target) => target.personaId !== source.personaId)];
				for (const target of targets) {
					damagePersona(target.player, target.personaId, 50, { source, label: title });
				}
				scheduleDamageTick(480, () => {
					for (const target of targets) {
						const card = readPersona(target);
						if (!card || card.currentHp <= 0) continue;
						damagePersona(target.player, target.personaId, Math.round((card.maxHp * turn) / 100), { source, label: title });
					}
					for (const target of targets) {
						if ((readPersona(target)?.currentHp ?? 0) > 0) {
							updateKit(target, (kit) => ({ ...kit, stunTurns: Math.max(kit.stunTurns, 1) }));
						}
					}
					setInert(source);
				});
				break;
			}
			case "yan": {
				if (!fallenAlly) return;
				liveObjects.current[source.player].forEach((object, slot) => {
					if (object) destroyObjectAt(source.player, slot);
				});
				const target = { player: source.player, personaId: fallenAlly.id };
				updatePersona(target, (persona) => ({
					...persona,
					inert: false,
					kit: { ...persona.kit, revivalTurn: 0, deathReaction: false, stunTurns: 0 },
				}));
				healPersona(target, fallenAlly.maxHp, true);
				syncDeckSlots(target.player);
				setInert(source);
				break;
			}
			case "xi": {
				const credits = acting.kit.credits;
				const canDamage = livingTeam(opponent).some(canTarget);
				const canHeal = livingTeam(source.player).length > 0;
				const applyCredits = (damage: number) => {
					if (!commitUltimate()) return;
					const healing = credits - damage;
					updateKit(source, (kit) => ({ ...kit, credits: 0 }));
					const spendHealing = () => {
						if (healing > 0 && canHeal)
							chooseCombatTarget(
								source,
								"ally",
								(target) => {
									healPersona(target, healing);
									setInert(source);
								},
								{ required: true },
							);
						else setInert(source);
					};
					if (damage > 0 && canDamage)
						chooseCombatTarget(
							source,
							"opponent",
							(target) => {
								attackTarget(source, target, damage);
								spendHealing();
							},
							{ required: true, attack: true },
						);
					else spendHealing();
				};
				if (canDamage && canHeal)
					setCombatRange({
						title,
						min: 0,
						max: credits,
						label: tr("Damage credits", "Crédits de dégâts"),
						description: tr(`Split ${credits} credits between damage and healing. Unassigned damage credits are used for healing.`, `Répartissez ${credits} crédits entre dégâts et soins. Les crédits restants sont utilisés pour les soins.`),
						confirm: applyCredits,
					});
				else applyCredits(canDamage ? credits : 0);
				break;
			}
			case "fred": {
				if (ally) updateKit(ally, (kit) => ({ ...kit, resetChance: 0.25 }));
				const attack = () => {
					if (!livingTeam(opponent).some(canTarget)) {
						setInert(source);
						return;
					}
					rollCombatDice(title, tr("Both opponents take the total. This attack has a 75% chance of repeating.", "Les deux adversaires subissent le total. Cette attaque a 75 % de chances de se répéter."), 6, ({ total }) => {
						damageTeam(opponent, total, source);
						if (livingTeam(opponent).some(canTarget) && rollChance(0.75)) attack();
						else setInert(source);
					});
				};
				attack();
				break;
			}
			case "charbel": {
				setBattleObjects((current) => current.map((slots) => slots.map(() => null)) as BattleObjects);
				for (const side of [0, 1] as const)
					updateReactionDeck(side, (deck) => ({
						...deck,
						slots: deck.slots.map(() => null),
						discards: deck.discards + deck.slots.filter(Boolean).length,
					}));
				const targets = [...livingTeam(opponent), ...livingTeam(source.player)];
				const resolveNext = (index: number) => {
					const target = targets[index];
					if (!target) {
						setInert(source);
						return;
					}
					const highest = target.player === opponent;
					rollCombatDice(
						`${title} · ${displayName(target.personaId)}`,
						highest ? tr("The higher die deals 20 damage per pip.", "Le dé le plus élevé inflige 20 dégâts par point.") : tr("The lower die deals 20 damage per pip.", "Le dé le plus bas inflige 20 dégâts par point."),
						2,
						({ rolls }) => {
							const value = highest ? Math.max(...rolls) : Math.min(...rolls);
							damagePersona(target.player, target.personaId, 20 * value, { source, effect: true });
							resolveNext(index + 1);
						},
						false,
					);
				};
				resolveNext(0);
				break;
			}
			case "tom": {
				damageTeam(opponent, 40, source, { critical: rollAttackCrit(source, 25), criticalDamage: 70 });
				for (const persona of liveTeams.current?.[opponent] ?? []) {
					for (const ability of battleAbilities) changeAbilityCost({ player: opponent, personaId: persona.id }, ability, 2);
				}
				const partner = ally && readPersona(ally);
				if (ally && partner) {
					for (const ability of battleAbilities) {
						if (abilityCost(partner, ability, phaseRef.current) > 1) changeAbilityCost(ally, ability, -1);
					}
				}
				setInert(source);
				break;
			}
			case "samuel":
				updateKit(source, (kit) => ({ ...kit, mushTurn: phaseRef.current, mushMathUses: 0, mushCheersUsed: false }));
				break;
			case "paul": {
				const restoredHp = fromDeath ? 100 : acting.maxHp;
				updatePersona(source, (current) => ({
					...current,
					currentHp: restoredHp,
					damageTrailHp: restoredHp,
					kit: { ...current.kit, cigKingUsed: true },
				}));
				const change = restoredHp - acting.currentHp;
				if (change !== 0) showCombatImpact(source.player, source.personaId, Math.abs(change), change > 0 ? "heal" : "damage", title);
				if (!reactionsBlocked(source.player)) {
					const cards = takeReactions(source.player, 2, false);
					setImmediateCards(cards.map((card) => ({ player: source.player, card })));
				}
				break;
			}
		}
	};

	// Grape is needed as an actual attack source for Xi's elimination reaction.
	const resolveGrape = (source: Combatant) => {

		for (const side of [0, 1] as const) {
			for (const target of livingTeam(side)) {
				const persona = readPersona(target);
				if (target.personaId === "xi" && persona) {
					damagePersona(side, target.personaId, persona.currentHp, { source, grape: true, bypassImmunity: true });
				} else if (side !== source.player) updateKit(target, (kit) => ({ ...kit, stunTurns: Math.max(kit.stunTurns, 2) }));
				else if (target.personaId !== source.personaId) damagePersona(side, target.personaId, 60, { source });
			}
		}
		setInert(source);
	};

	const getJesusRolledTarget = (roll: number, player: PlayerIndex, sourcePersonaId: string) => {
		if (!battleTeams) return null;
		if (roll <= 2) {
			const ally = battleTeams[player].find((persona) => persona.id !== sourcePersonaId) ?? null;
			return ally ? { player, persona: ally } : null;
		}
		const opponent: PlayerIndex = player === 0 ? 1 : 0;
		const targetIndex = roll <= 4 ? 0 : 1;
		const target = battleTeams[opponent][targetIndex] ?? null;
		return target ? { player: opponent, persona: target } : null;
	};

	const resolveJesusGamblingPower = (player: PlayerIndex, sourcePersonaId: string, roll: number, ultimateActive: boolean) => {
		const source = { player, personaId: sourcePersonaId };
		const kit = readPersona(source)?.kit;
		const intendedDamage = kit?.casinoTurn === phaseRef.current && kit.casinoRoll === 4 ? 60 : ultimateActive && roll === 6 ? 70 : 40;
		if (ultimateActive && roll === 6) {
			const opponent: PlayerIndex = player === 0 ? 1 : 0;
			const livingTargets = battleTeams?.[opponent].filter((persona) => persona.currentHp > 0) ?? [];
			if (livingTargets.length > 0) {
				chooseCombatTarget(source, "opponent", (target) => attackTarget(source, target, intendedDamage), { attack: true });
				return;
			}
			const missedTarget = battleTeams?.[opponent][1];
			if (missedTarget) showCombatImpact(opponent, missedTarget.id, intendedDamage, "miss", content.playtest.miss);
			return;
		}

		const tunnel = tunnelTarget(source);
		if (tunnel) {
			attackTarget(source, tunnel, intendedDamage);
			return;
		}
		const target = getJesusRolledTarget(roll, player, sourcePersonaId);
		if (!target) return;
		if (target.persona.currentHp <= 0) {
			showCombatImpact(target.player, target.persona.id, intendedDamage, "miss", content.playtest.miss);
			return;
		}
		attackTarget(source, { player: target.player, personaId: target.persona.id }, intendedDamage);
	};

	const requestJesusAbilityOne = (player: PlayerIndex, source: BattlePersona, commit = () => payAbility({ player, personaId: source.id }, "ability1")) => {
		if (!commit()) return;
		setPendingAction(null);
		setOpenPlayerPanel(null);
		const hiddenRoll = rollHiddenD6();
		resolveJesusGamblingPower(player, source.id, hiddenRoll, Boolean(jesusUltimateRef.current[`${player}:${source.id}`]));
	};

	const requestJesusAbilityTwo = (player: PlayerIndex, source: BattlePersona, commit = () => payAbility({ player, personaId: source.id }, "ability2")) => {
		if (!commit()) return;
		const opponent: PlayerIndex = player === 0 ? 1 : 0;
		damagePersona(player, source.id, 20, { bypassImmunity: true });
		if (!liveObjects.current[opponent].some(Boolean)) return;
		setPendingAction({ kind: "destroy-object", sourcePlayer: player, targetPlayer: opponent });
		setOpenPlayerPanel({ player: opponent, kind: "objects" });
	};

	const destroyBattleObject = (player: PlayerIndex, slot: number) => {
		if (pendingAction?.kind !== "destroy-object" || pendingAction.targetPlayer !== player) return;
		const objectId = battleObjects[player][slot];
		if (!objectId) return;
		destroyObjectAt(player, slot);
		setPendingAction(null);
		setOpenPlayerPanel(null);
	};

	const requestVictorAbilityOne = (player: PlayerIndex, source: BattlePersona) => {
		if (!payAbility({ player, personaId: source.id }, "ability1")) return;
		const victor = { player, personaId: source.id };
		chooseCombatTarget(
			victor,
			"any",
			(target) => {
				attackTarget(victor, target, 15);
				applyBurns(target.player, target.personaId, 3);
			},
			{ attack: true },
		);
	};

	const requestVictorAbilityTwo = (player: PlayerIndex, source: BattlePersona, commit = () => payAbility({ player, personaId: source.id }, "ability2")) => {
		if (!commit()) return;
		setPendingAction(null);
		setOpenPlayerPanel(null);
		setVictorRoll({ player, sourcePersonaId: source.id, result: null });
	};

	const resolveVictorRoll = (rollState: NonNullable<VictorRoll>) => {
		if (!rollState.result) return;
		const opponent: PlayerIndex = rollState.player === 0 ? 1 : 0;
		battleTeams?.[opponent].forEach((target) => {
			if (target.currentHp <= 0) return;
			damagePersona(opponent, target.id, rollState.result!.total, { source: { player: rollState.player, personaId: rollState.sourcePersonaId } });
			applyBurns(opponent, target.id, 2);
		});
	};

	const resolveVictorUltimate = (player: PlayerIndex, sourcePersonaId: string) => {
		if (!battleTeams) return;
		const opponent: PlayerIndex = player === 0 ? 1 : 0;
		const targets = [...battleTeams[opponent].map((persona) => ({ player: opponent, persona })), ...battleTeams[player].filter((persona) => persona.id !== sourcePersonaId).map((persona) => ({ player, persona }))];
		let killedAtLeastOne = false;

		targets.forEach((target) => {
			if (target.persona.currentHp <= 0) return;
			const damage = 30 + getBurnCount(target.persona) * 10;
			const appliedDamage = damagePersona(target.player, target.persona.id, damage, { source: { player, personaId: sourcePersonaId } });
			if (appliedDamage >= target.persona.currentHp) killedAtLeastOne = true;
		});

		setBattleObjects((current) => {
			const next = current.map((slots) => [...slots]) as BattleObjects;
			next[player] = current[player].map(() => null);
			return next;
		});
		setBattleTeams((current) => {
			if (!current) return current;
			return current.map((team) => team.map((persona) => ({ ...persona, burns: [] }))) as unknown as BattleTeams;
		});
		if (!killedAtLeastOne) setInert({ player, personaId: sourcePersonaId });
	};

	const resolvePlaceholderHit = useEffectEvent((source: Combatant, target: Combatant) => {
		if ((readPersona(target)?.currentHp ?? 0) > 0 && payAbility(source, "ability1")) attackTarget(source, target, 25);
	});

	const beginTargetingDrag = (event: ReactPointerEvent<HTMLButtonElement>, sourcePlayer: PlayerIndex, sourcePersonaId: string) => {
		if (event.pointerType === "mouse" && event.button !== 0) return;
		const bounds = event.currentTarget.getBoundingClientRect();
		const drag: TargetingDrag = {
			pointerId: event.pointerId,
			sourcePlayer,
			sourcePersonaId,
			startX: bounds.left + bounds.width / 2,
			startY: bounds.top + bounds.height / 2,
			currentX: event.clientX,
			currentY: event.clientY,
			moved: false,
			hoveredTarget: null,
		};
		suppressTargetClickRef.current = false;
		targetingDragRef.current = drag;
		setTargetingDrag(drag);
		setHoveredBattleTarget(null);
		setPendingAction(null);
		setOpenPlayerPanel(null);
	};

	useEffect(() => {
		const findTarget = (clientX: number, clientY: number, sourcePlayer: PlayerIndex) => {
			const card = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-battle-player][data-battle-persona]");
			if (!card) return null;
			const player = Number(card.dataset.battlePlayer);
			const personaId = card.dataset.battlePersona;
			if ((player !== 0 && player !== 1) || !personaId || player === sourcePlayer) return null;
			const target = liveTeams.current?.[player].find((card) => card.id === personaId);
			if (!target || target.kit.vapeTurn >= phaseRef.current) return null;
			return { player: player as PlayerIndex, personaId };
		};

		const moveTargetingTrail = (event: PointerEvent) => {
			const drag = targetingDragRef.current;
			if (!drag || event.pointerId !== drag.pointerId) return;
			event.preventDefault();
			const moved = drag.moved || Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 6;
			const next = {
				...drag,
				currentX: event.clientX,
				currentY: event.clientY,
				moved,
				hoveredTarget: findTarget(event.clientX, event.clientY, drag.sourcePlayer),
			};
			targetingDragRef.current = next;
			setTargetingDrag(next);
		};

		const finishTargeting = (event: PointerEvent, cancelled = false) => {
			const drag = targetingDragRef.current;
			if (!drag || event.pointerId !== drag.pointerId) return;
			const target = cancelled ? null : findTarget(event.clientX, event.clientY, drag.sourcePlayer);
			if (drag.moved) {
				suppressTargetClickRef.current = true;
				window.setTimeout(() => {
					suppressTargetClickRef.current = false;
				}, 0);
				if (target) resolvePlaceholderHit({ player: drag.sourcePlayer, personaId: drag.sourcePersonaId }, target);
				setPendingAction(null);
			}
			targetingDragRef.current = null;
			setTargetingDrag(null);
		};

		const cancelTargeting = (event: PointerEvent) => finishTargeting(event, true);
		window.addEventListener("pointermove", moveTargetingTrail, { passive: false });
		window.addEventListener("pointerup", finishTargeting);
		window.addEventListener("pointercancel", cancelTargeting);
		return () => {
			window.removeEventListener("pointermove", moveTargetingTrail);
			window.removeEventListener("pointerup", finishTargeting);
			window.removeEventListener("pointercancel", cancelTargeting);
		};
	}, [liveTeams]);

	const resolvePersonaSelection = (player: PlayerIndex, personaId: string) => {
		const selectedTarget = { player, personaId };
		if (pendingAction?.kind === "kit-target") {
			if (isHidden(selectedTarget)) return;
			if (!pendingAction.allows(selectedTarget, readPersona(selectedTarget)?.currentHp ?? 0)) return;
			setPendingAction(null);
			setHoveredBattleTarget(null);
			pendingAction.resolve(selectedTarget);
			return;
		}
		setSelectedPersonaId(personaId);
	};

	const requestUltimate = (source: Combatant) => {

		const ultimateId = equippedUltimateId(readPersona(source));
		if (!ultimateId) return;
		if (ultimateId === "seb") {
			setCombatChoice({
				title: abilityName("seb", "ultimate"),
				description: tr("Triggers automatically on lethal damage. Choose an attack pattern, then a final target.", "Se déclenche automatiquement sur des dégâts mortels. Choisissez un mode d’attaque, puis une dernière cible."),
				options: [],
			});
			return;
		}
		if (ultimateId === "oscar" && !livingTeam(source.player).some((ally) => ally.personaId !== source.personaId && readPersona(ally)?.inert)) {
			setCombatChoice({
				title: abilityName(ultimateId, "ultimate"),
				description: tr("Oscar needs a living Inert ally.", "Oscar a besoin d’un allié vivant et inerte."),
				options: [],
			});
			return;
		}
		if (ultimateId === "yan" && (!yanRevivalTarget(source) || !liveObjects.current[source.player].some(Boolean))) {
			setCombatChoice({
				title: abilityName(ultimateId, "ultimate"),
				description: tr("You need a defeated ally and at least one Object to sacrifice.", "Il faut un allié éliminé et au moins un Objet à sacrifier."),
				options: [],
			});
			return;
		}
		setPendingAction(null);
		setOpenPlayerPanel(null);
		setPendingUltimate(source);
	};

	const confirmUltimate = () => {
		if (!pendingUltimate) return;
		const source = pendingUltimate;
		setPendingUltimate(null);
		const ultimateId = equippedUltimateId(readPersona(source));
		if (!ultimateId) return;
		if (ultimateId === "kenny" && liveObjects.current[opponentOf(source.player)].includes("tenacity")) {
			setCombatChoice({
				title: abilityName("kenny", "ultimate"),
				description: tr("Copy Tenacity for this turn. Who should survive a lethal hit at 1 HP?", "Copiez Ténacité pour ce tour. Qui doit survivre à un coup mortel avec 1 PV ?"),
				options: [
					...livingTeam(source.player).map((target) => ({
						label: displayName(target.personaId),
						choose: () => resolveKitUltimate(source, false, target),
					})),
					{ label: tr("Curse only", "Malédiction seule"), choose: () => resolveKitUltimate(source) },
				],
			});
			return;
		}
		if (hasPersonaKit(ultimateId)) {
			resolveKitUltimate(source);
			return;
		}

		if (!payAbility(source, "ultimate")) return;
		if (ultimateId === "jesus") {
			const ultimateKey = `${source.player}:${source.personaId}`;
			jesusUltimateRef.current[ultimateKey] = {
				...source,
				protectedTurnsRemaining: 5,
				immuneThisTurn: false,
				pendingStart: true,
			};
			setActiveJesusUltimates((current) => ({ ...current, [ultimateKey]: true }));
		} else if (ultimateId === "victor") resolveVictorUltimate(source.player, source.personaId);
		else {
			damageTeam(opponentOf(source.player), 40, source);
			setInert(source);
		}
	};

	const requestMatchPrompt = (prompt: "leave" | "surrender") => {
		setSettingsMenuOpen(false);
		setOpenPlayerPanel(null);
		setMatchPrompt(prompt);
	};

	const requestMainMenu = () => {
		if (result !== null) setReviewBoard(false);
		else requestMatchPrompt("leave");
	};

	const resetBattle = () => {
		setSurrenderWinner(null);
		setMatchPrompt(null);
		Object.values(damageTrailTimers.current).forEach((timer) => window.clearTimeout(timer));
		damageTrailTimers.current = {};
		Object.values(hitFlashTimers.current).forEach((timer) => window.clearTimeout(timer));
		hitFlashTimers.current = {};
		if (tweakOrbTimerRef.current !== null) window.clearTimeout(tweakOrbTimerRef.current);
		tweakOrbTimerRef.current = null;
		clearScheduledPopSounds();
		setTweakOrbs([]);
		setTweakGainPlayer(null);
		setPhase("setup");
		setActivePicker(0);
		setBattleTeams(null);
		setTweakPools([0, 0]);
		setOpenPlayerPanel(null);
		setReactionDecks([createReactionDeck(), createReactionDeck()]);
		dealtDirectDamage.current = [false, false];
		setDrawNotice([0, 0]);
		setReactionQueue([]);
		setImmediateCards([]);
		setCombatChoice(null);
		setCombatRange(null);
		setCombatRoll(null);
		setDamageResolving(false);
		setPendingAction(null);
		setReviewBoard(false);
		setVictorRoll(null);
		setActiveJesusUltimates({});
		setBattleObjects(emptyDecks());
		setTooFarBonus(1);
		setCombatImpacts([]);
		pendingReset.current = null;
		combatImpactTimersRef.current.forEach((timer) => window.clearTimeout(timer));
		combatImpactTimersRef.current = [];
		damageTimersRef.current.forEach((timer) => window.clearTimeout(timer));
		damageTimersRef.current = [];
		jesusUltimateRef.current = {};
		statusSequenceRef.current = 0;
		setSettingsMenuOpen(false);
		setPendingUltimate(null);
		targetingDragRef.current = null;
		setTargetingDrag(null);
	};

	const animateTweakGain = (player: PlayerIndex) => {
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		const target = document.querySelector<HTMLElement>(`.battle-team-zone.is-player-${player + 1} .battle-tweak-counter`);
		if (!target) return;

		const targetBounds = target.getBoundingClientRect();
		const targetX = targetBounds.left + targetBounds.width / 2;
		const targetY = targetBounds.top + targetBounds.height / 2;
		const orbs: TweakOrb[] = [];

		liveTeams.current?.[player].forEach((card, personaIndex) => {
			if (card.currentHp <= 0) return;
			const personaId = card.id;
			const production = productionFor(card);
			const source = document.querySelector<HTMLElement>(`[data-battle-player="${player}"][data-battle-persona="${personaId}"] .battle-persona-tweak`);
			if (!source || production === 0) return;

			const sourceBounds = source.getBoundingClientRect();
			const sourceX = sourceBounds.left + sourceBounds.width / 2;
			const sourceY = sourceBounds.top + sourceBounds.height / 2;
			for (let orbIndex = 0; orbIndex < production; orbIndex += 1) {
				const spread = (orbIndex - (production - 1) / 2) * 1.5;
				const destinationSpread = (((orbIndex + personaIndex) % 3) - 1) * 2.5;
				orbs.push({
					id: ++tweakOrbSequenceRef.current,
					startX: sourceX + spread,
					startY: sourceY,
					deltaX: targetX + destinationSpread - sourceX - spread,
					deltaY: targetY - sourceY,
					delay: personaIndex * 65 + orbIndex * 55,
					duration: 560 + (orbIndex % 2) * 45,
				});
			}
		});

		if (orbs.length === 0) return;
		if (tweakOrbTimerRef.current !== null) window.clearTimeout(tweakOrbTimerRef.current);
		setTweakOrbs(orbs);
		setTweakGainPlayer(player);
		const animationLength = Math.max(...orbs.map((orb) => orb.delay + orb.duration)) + 100;
		tweakOrbTimerRef.current = window.setTimeout(() => {
			setTweakOrbs([]);
			setTweakGainPlayer(null);
			tweakOrbTimerRef.current = null;
		}, animationLength);
	};

	const endTurn = () => {
		if (phaseRef.current !== phaseNumber || (boardLocked && !skipTurn) || (pendingAction?.kind === "kit-target" && pendingAction.required)) return;
		const nextPlayer = opponentOf(activePlayer);
		setOpenPlayerPanel(null);
		for (const persona of liveTeams.current?.[activePlayer] ?? []) {
			const target = { player: activePlayer, personaId: persona.id };
			if (persona.kit.mushTurn === phaseRef.current) setInert(target);
			if (persona.kit.attackBonusPercent) updateKit(target, (kit) => ({ ...kit, attackBonusPercent: 0 }));
			if (persona.kit.stunTurns > 0) updateKit(target, (kit) => ({ ...kit, stunTurns: kit.stunTurns - 1 }));
		}
		phaseRef.current += 1;
		setPendingAction(null);
		setPendingUltimate(null);
		Object.entries(jesusUltimateRef.current).forEach(([key, state]) => {
			if (state.pendingStart) {
				jesusUltimateRef.current[key] = { ...state, pendingStart: false, immuneThisTurn: Math.random() < 0.5 };
				return;
			}
			const completedJesusTurn = activePlayer === state.player;
			const turnsRemaining = completedJesusTurn ? state.protectedTurnsRemaining - 1 : state.protectedTurnsRemaining;
			if (turnsRemaining <= 0) {
				delete jesusUltimateRef.current[key];
				setActiveJesusUltimates((current) => {
					const next = { ...current };
					delete next[key];
					return next;
				});
				setInert(state);
			} else jesusUltimateRef.current[key] = { ...state, protectedTurnsRemaining: turnsRemaining, immuneThisTurn: Math.random() < 0.5 };
		});
		if (nextPlayer === 0) {
			const round = Math.ceil(phaseRef.current / 2);
			if (round % 2 === 0) {
				const drawFor = (player: PlayerIndex) =>
					takeReactions(player, dealtDirectDamage.current[player] ? 1 : 2, true).length;
				setDrawNotice([drawFor(0), drawFor(1)]);
			}
			dealtDirectDamage.current = [false, false];
		}
		runTurnStart(nextPlayer);
		const generatedTweak = livingTeam(nextPlayer).reduce((total, { personaId }) => total + productionFor(readPersona({ player: nextPlayer, personaId })!), 0);
		animateTweakGain(nextPlayer);
		gainTweak(nextPlayer, generatedTweak);
		tickTurnDamage(nextPlayer);
		targetingDragRef.current = null;
		setTargetingDrag(null);
		setActivePlayer(nextPlayer);
		setPhaseNumber(phaseRef.current);
	};

	const resolveImmediateCard = useEffectEvent(() => {
		const first = immediateCards[0];
		if (first) inspectReaction(first.player, first.card);
	});
	useEffect(() => {
		if (!immediateCards.length || combatChoice || pendingAction || damageResolving) return;
		const timer = window.setTimeout(resolveImmediateCard, 250);
		return () => window.clearTimeout(timer);
	}, [immediateCards, combatChoice, pendingAction, damageResolving]);


	const advanceSkippedTurn = useEffectEvent(endTurn);
	useEffect(() => {
		if (!skipTurn) return;
		const timer = window.setTimeout(() => advanceSkippedTurn(), 2000);
		return () => window.clearTimeout(timer);
	}, [skipTurn, phaseNumber]);

	useEffect(() => {
		const dialog = leaveMatchRef.current;
		if (!dialog || (!matchPrompt && (result === null || reviewBoard))) return;
		dialog.showModal();
		return () => dialog.close();
	}, [matchPrompt, result, reviewBoard]);

	const beginLastStand = useEffectEvent((source: Combatant) => {
		setCombatChoice(katanaChoice(source, true));
	});
	const reactionPersona = deathReaction && battleTeams?.[deathReaction.player].find((persona) => persona.id === deathReaction.personaId);
	useEffect(() => {
		if (!showDeathReaction || !deathReaction || equippedUltimateId(reactionPersona) !== "seb") return;
		const timer = window.setTimeout(() => beginLastStand(deathReaction), 300);
		return () => window.clearTimeout(timer);
	}, [showDeathReaction, deathReaction, reactionPersona]);


	const deathReactionCost = reactionPersona ? abilityCost(reactionPersona, "ultimate", phaseNumber) : 0;
	const rollLabels = (title: string, description: string, close: string) => ({
		title,
		description,
		close,
		diceCount: content.playtest.diceCount,
		decreaseDice: content.playtest.decreaseDice,
		increaseDice: content.playtest.increaseDice,
		rollDice: content.playtest.rollDice,
		rolling: content.playtest.rollingDice,
		rollAgain: content.playtest.rollAgain,
		total: content.playtest.diceTotal,
		damage: tr("Base damage", "Dégâts de base"),
	});

	return (
		<div className={`page-view play-view screen-enter${phase === "battle" ? " is-battle-active" : ""}`}>
			<ScreenHeader
				onMenu={phase === "battle" ? requestMainMenu : onMenu}
				content={content}
				language={language}
				onLanguageChange={onLanguageChange}
				musicMuted={musicMuted}
				onMusicToggle={onMusicToggle}
				collapsible={phase === "battle"}
				centerContent={
					phase === "battle" && (
						<>
							{replaceTokens(content.playtest.turn, { turn: turnNumber })} · {activeTurnLabel}
						</>
					)
				}
				extraAction={phase === "battle" ? { label: content.playtest.resetMatch, onClick: resetBattle } : undefined}
				menuOpen={phase === "battle" ? settingsMenuOpen : undefined}
				onMenuOpenChange={setSettingsMenuOpen}
			/>

			{phase === "setup" ? (
				<main className="play-setup" aria-label={content.ui.playAria}>
					<header className="playtest-title">
						<span>{content.playtest.setupEyebrow}</span>
						<h2>{content.playtest.setupTitle}</h2>
						<p>{content.playtest.setupIntro}</p>
					</header>

					<section className="duo-builders" aria-label={content.playtest.setupTitle}>
						{([0, 1] as PlayerIndex[]).map((player) => {
							const selectedPersonaIds = selectedTeams[player].filter((personaId): personaId is string => Boolean(personaId));
							const synergy = findSynergy(content, selectedPersonaIds);
							return (
								<article className={`duo-builder${activePicker === player ? " is-active" : ""}`} key={player}>
									<button className="duo-builder-select" type="button" onClick={() => setActivePicker(player)}>
										<span>{playerLabels[player]}</span>
										<small>{replaceTokens(content.playtest.selectionCount, { count: selectedPersonaIds.length })}</small>
									</button>
									<div className="duo-builder-slots">
										{[0, 1].map((slot) => {
											const persona = content.personas.find((entry) => entry.id === selectedTeams[player][slot]);
											const hasFullArt = persona ? Boolean(fullArtAvailability[persona.id]) : false;
											const usesFullArt = persona ? hasFullArt && Boolean(fullArtChoices[persona.id]) : false;
											return (
												<div className={`duo-builder-slot${persona ? " is-filled" : ""}${usesFullArt ? " is-full-art" : ""}`} key={slot}>
													<button className="duo-builder-slot-select" type="button" aria-label={`${playerLabels[player]} ${slot + 1}`} onClick={() => openPersonaPicker(player, slot)}>
														{persona ? (
															<>
																<PersonaArtwork name={usesFullArt ? `${persona.asset}FullArt` : persona.asset} className="duo-builder-image" />
																<strong>{persona.name}</strong>
															</>
														) : (
															<span>{slot + 1}</span>
														)}
													</button>
													{persona && (
														<>
															<PersonaArtwork
																name={`${persona.asset}FullArt`}
																className="duo-full-art-probe"
																eager
																onAvailabilityChange={(isAvailable) => setFullArtAvailability((current) => (current[persona.id] === isAvailable ? current : { ...current, [persona.id]: isAvailable }))}
															/>
															<button
																className={`duo-full-art-toggle${usesFullArt ? " is-checked" : ""}`}
																type="button"
																disabled={!hasFullArt}
																aria-pressed={usesFullArt}
																aria-label={`${content.ui.fullArt}: ${persona.name}`}
																title={hasFullArt ? content.ui.fullArt : content.playtest.unavailable}
																onClick={() => setFullArtChoices((current) => ({ ...current, [persona.id]: !current[persona.id] }))}
															>
																<span aria-hidden="true" />
																{content.ui.fullArt}
															</button>
														</>
													)}
												</div>
											);
										})}
									</div>
									<div className="duo-objects">
										<div className="duo-object-heading">
											<strong>{content.playtest.objects}</strong>
											{chosenObjects[player].length === 4 && <span>Marion +1</span>}
											<b>{chosenObjects[player].filter(Boolean).length} / {chosenObjects[player].length}</b>
										</div>
										<div className="duo-object-slots">
											{chosenObjects[player].map((id, slot) => (
												<button className={id ? "has-card" : ""} key={slot} type="button"
													aria-label={`${playerLabels[player]} · ${content.playtest.objects} ${slot + 1} · ${id ? content.bestiary.cards[id].name : content.playtest.emptyObject}`}
													onClick={() => { setActivePicker(player); setObjectPicker({ player, slot }); }}>
													{id ? <ObjectIcon id={id} /> : <span aria-hidden="true">+</span>}
													<strong>{id ? content.bestiary.cards[id].name : `${tr("Object", "Objet")} ${slot + 1}`}</strong>
												</button>
											))}
										</div>
									</div>
									<div className={`duo-synergy-status${synergy ? ` is-${synergy.category.tone}` : ""}`}>
										<strong>{synergy ? replaceTokens(content.playtest.synergyFound, { type: synergy.category.label }) : content.playtest.noSynergy}</strong>
										{synergy && <span>{synergy.synergy.personas.map((persona) => persona.name).join(" + ")}</span>}
									</div>
								</article>
							);
						})}
					</section>

					<section className="playtest-roster" aria-label={content.ui.collection}>
						{content.personas.map((persona) => {
							const selectedBy = ([0, 1] as PlayerIndex[]).filter((player) => selectedTeams[player].includes(persona.id));
							const unavailable = Boolean(persona.placeholder);
							return (
								<button
									className={`playtest-roster-card${selectedTeams[activePicker].includes(persona.id) ? " is-selected" : ""}${unavailable ? " is-unavailable" : ""}`}
									type="button"
									disabled={unavailable}
									onClick={() => togglePersona(persona)}
									key={persona.id}
								>
									<div className="playtest-roster-art">
										<PersonaArtwork name={persona.asset} className="playtest-roster-image" />
										<span>{persona.name}</span>
										<div className="roster-selection-marks">
											{selectedBy.map((player) => (
												<b key={player}>P{player + 1}</b>
											))}
										</div>
									</div>
									<div className="playtest-roster-copy">
										<strong>{persona.name}</strong>
										<small>{unavailable ? content.playtest.unavailable : `${persona.health} ${content.ui.hpShort} · ${persona.tweak} ${content.ui.tweak}`}</small>
									</div>
								</button>
							);
						})}
					</section>

					<button className="playtest-start-button" type="button" disabled={!readyToPlay} onClick={startBattle}>
						{content.playtest.startMatch}
					</button>
				</main>
			) : (
				<main className={`playtest-board${pendingAction ? " has-pending-action" : ""}`} aria-label={content.ui.playAria}>
					<header className="battle-status-bar">
						<div>
							<span>{replaceTokens(content.playtest.turn, { turn: turnNumber })}</span>
							<strong>{activeTurnLabel}</strong>
						</div>
						<span className="unlimited-time">{content.playtest.unlimitedTime}</span>
						<button type="button" onClick={resetBattle}>
							{content.playtest.resetMatch}
						</button>
					</header>

					{pendingAction && (
						<div className="battle-action-prompt">
							<span id="battle-target-instruction" role="status">
								{pendingAction.kind === "kit-target" ? pendingAction.prompt : content.playtest.jesusDestroyPrompt}
							</span>
							{(pendingAction.kind !== "kit-target" || !pendingAction.required) && (
								<button type="button" onClick={() => setPendingAction(null)}>
									{content.playtest.cancel}
								</button>
							)}
						</div>
					)}

					<div className="battlefield">
						{([0, 1] as PlayerIndex[]).map((player) => {
							const opposingPlayer: PlayerIndex = player === 0 ? 1 : 0;
							return (
								<section key={player} className={`battle-team-zone is-player-${player + 1}${activePlayer === player ? " is-active" : ""}`}>
									<header className="battle-team-heading">
										<div className="battle-player-label">
											<span>{activePlayer === player ? activeTurnLabel : playerLabels[player]}</span>
										</div>
										<div className="battle-nav-actions">
											<button
												className={`battle-nav-slot is-reactions${openPlayerPanel?.player === player && openPlayerPanel.kind === "reactions" ? " is-active" : ""}`}
												type="button"
												title={content.playtest.reactions}
												aria-label={playerLabels[player] + " · " + content.playtest.reactions + " " + reactionDecks[player].slots.filter(Boolean).length + "/" + reactionDecks[player].slots.length}
												aria-expanded={openPlayerPanel?.player === player && openPlayerPanel.kind === "reactions"}
												aria-controls={`reaction-rack-${player}`}
												onClick={() => setOpenPlayerPanel((current) => (current?.player === player && current.kind === "reactions" ? null : { player, kind: "reactions" }))}
											>
												<svg viewBox="0 0 24 24" aria-hidden="true">
													<path d="M13.5 2 5 13h6l-1 9 9-13h-6l.5-7Z" />
												</svg>
											<span>{content.playtest.reactions}</span>
											<b>{reactionDecks[player].slots.filter(Boolean).length}/{reactionDecks[player].slots.length}</b>
											{drawNotice[player] > 0 && (
												<span className="reaction-pickups" key={turnNumber} role="status">
													{Array.from({ length: drawNotice[player] }, (_, i) => <strong key={i}>+1</strong>)}
												</span>
											)}
											</button>
											<button
												className={`battle-nav-slot is-objects${openPlayerPanel?.player === player && openPlayerPanel.kind === "objects" ? " is-active" : ""}`}
												type="button"
												title={content.playtest.objects}
												aria-label={playerLabels[player] + " · " + content.playtest.objects + " " + battleObjects[player].filter(Boolean).length + "/" + battleObjects[player].length}
												aria-expanded={openPlayerPanel?.player === player && openPlayerPanel.kind === "objects"}
												aria-controls={`object-rack-${player}`}
												onClick={() => setOpenPlayerPanel((current) => (current?.player === player && current.kind === "objects" ? null : { player, kind: "objects" }))}
											>
												<svg viewBox="0 0 24 24" aria-hidden="true">
													<path d="M12 2 20 5v6c0 5.1-3.2 8.8-8 11-4.8-2.2-8-5.9-8-11V5l8-3Z" />
													<path d="m8.7 12 2.1 2.1 4.7-5" />
												</svg>
											<span>{content.playtest.objects}</span>
											<b>{battleObjects[player].filter(Boolean).length}/{battleObjects[player].length}</b>
											</button>
										</div>
										<div aria-live="polite" className={`battle-tweak-counter${tweakGainPlayer === player ? " is-receiving" : ""}`}>
											<span>{content.playtest.tweakPool}:</span>
											<TweakTotal value={tweakPools[player]} />
										</div>
										<div className={`battle-card-drawer battle-reaction-rack${openPlayerPanel?.player === player && openPlayerPanel.kind === "reactions" ? " is-open" : ""}`} inert={!(openPlayerPanel?.player === player && openPlayerPanel.kind === "reactions")} id={`reaction-rack-${player}`}>
											<strong className="battle-drawer-title">
												{content.playtest.reactions} · {tr("Deck", "Deck")} {reactionDecks[player].remaining} · {tr("Discard", "Défausse")} {reactionDecks[player].discards}
											</strong>
											<div className={`battle-drawer-slots${reactionDecks[player].slots.length === 3 ? " has-third-slot" : ""}`}>
												{reactionDecks[player].slots.map((card, slot) => {
													const details = card && content.bestiary.cards[card.id];
													return (
														<button
															className={`battle-reaction-slot${card ? " is-filled" : ""}`}
															type="button"
															title={details?.description ?? content.playtest.emptyReaction}
															aria-label={card && details ? `${details.name} · ${content.bestiary.rarities[card.rarity - 1]}` : `${content.playtest.emptyReaction} ${slot + 1}`}
															disabled={!card || boardLocked || Boolean(pendingAction)}
															onClick={() => card && inspectReaction(player, card, slot)}
															key={slot}
														>
															{card ? <ReactionFace card={card} content={content} /> : <span>{slot + 1}</span>}
														</button>
													);
												})}
											</div>
										</div>
										<div className={`battle-card-drawer battle-object-drawer${openPlayerPanel?.player === player && openPlayerPanel.kind === "objects" ? " is-open" : ""}`} id={`object-rack-${player}`}>
											<strong className="battle-drawer-title">{content.playtest.objects}</strong>
											<div className="battle-object-row" style={{ gridTemplateColumns: `repeat(${battleObjects[player].length}, minmax(0, 1fr))` }}>
												{battleObjects[player].map((objectId, slot) => {
													if (!objectId)
														return (
															<div className="battle-object-slot" title={content.playtest.emptyObject} key={slot}>
																<span>{slot + 1}</span>
															</div>
														);
													const details = content.bestiary.cards[objectId];
													const isDestroyTarget = pendingAction?.kind === "destroy-object" && pendingAction.targetPlayer === player;
													return (
														<button
															className={`battle-object-slot has-object${isDestroyTarget ? " is-destroy-target" : ""}`}
															type="button"
															disabled={!isDestroyTarget && (boardLocked || Boolean(pendingAction))}
															onClick={() => {
																if (isDestroyTarget) destroyBattleObject(player, slot);
																else setCombatChoice({ title: details.name, description: details.description, options: [] });
															}}
															title={details.description}
															aria-label={isDestroyTarget ? tr("Destroy ", "Détruire ") + details.name : details.name}
															key={objectId}
														>
															<ObjectIcon id={objectId} />
															<strong>{details.name}</strong>
															<small>{objectId === "tooFar" ? `+${tooFarBonus} Tweak / ${tr("turn", "tour")}` : details.badge}</small>
														</button>
													);
												})}
											</div>
										</div>
									</header>
									<div className="battle-team-layout">
										<div className="battle-personas">
											{battleTeams?.[player].map((battlePersona) => {
												const persona = content.personas.find((entry) => entry.id === battlePersona.id);
												if (!persona) return null;
												const firstSkill = skillAt(battlePersona, "ability1");
												const secondSkill = skillAt(battlePersona, "ability2");
												const ultimateSkill = skillAt(battlePersona, "ultimate");
												const passive = passiveOf(battlePersona);
												const skillAvailable = (skill: Skill | null, cost: number) =>
													Boolean(skill && !cheersSpent(battlePersona.kit, skill, phaseNumber) && canAffordPressure(skill, battlePersona) && (skill.id !== "gabriel" || skill.kind !== "ability2" || reactionDecks[player].remaining + reactionDecks[player].discards > 0) && (eyeCost(skill) ? battlePersona.kit.eyes >= cost : tweakPools[player] >= cost));
												const isJesus = persona.id === "jesus";
												const isVictor = persona.id === "victor";
												const hasNewKit = hasPersonaKit(persona.id) || Object.keys(battlePersona.kit.edits).length > 0;
												const hasImplementedKit = isJesus || isVictor || hasNewKit;
												const source = { player, personaId: persona.id };
												const abilityOneCost = abilityCost(battlePersona, "ability1", phaseNumber);
												const abilityTwoCost = abilityCost(battlePersona, "ability2", phaseNumber);
												const ultimateCost = abilityCost(battlePersona, "ultimate", phaseNumber);
												const baseFirstName = equippedName(battlePersona, "ability1");
												const abilityOneName = firstSkill?.id === "oscar" && firstSkill.kind === "ability1" ? `${baseFirstName} · ${battlePersona.kit.healDice}d6` : baseFirstName;
												const abilityTwoName = equippedName(battlePersona, "ability2");
												const ultimateName = equippedName(battlePersona, "ultimate");
												const usesFullArt = Boolean(fullArtChoices[persona.id] && fullArtAvailability[persona.id]);
												const isDefeated = battlePersona.currentHp <= 0;
												const hasTunnel = !isDefeated && battlePersona.kit.tunnelTurn >= phaseNumber;
												const canAct = !boardLocked && !pendingAction && activePlayer === player && !battlePersona.inert && !isDefeated && battlePersona.kit.stunTurns === 0;

												const noGymPartner = firstSkill?.id === "antoine" && firstSkill.kind === "ability1" && !gymPartner(battleTeams[player]);
												const costLabel = (ability: BattleAbility, cost: number) => {
													const skill = skillAt(battlePersona, ability);
													if (!skill) return "—";
													if (eyeCost(skill)) return `${cost} ${content.ui.eyes}`;
													if (skill.id === "jad" && skill.kind === "ability1") return "+1";
													if (skill.id === "marion" && skill.kind === "ability1") return "2";
													if (skill.id === "fred" && skill.kind === "ability1") return `${cost}+`;
													if (usesSheetCosts(skill.id) || battlePersona.kit.costChanges[ability] !== 0) return String(cost);
													return getAbilityCost(persona, ability);
												};
												const ultimateCostLabel = ultimateSkill?.id === "seb" ? "Auto" : costLabel("ultimate", ultimateCost);

												const ultimateDisabled = battlePersona.kit.cigKingUsed || battlePersona.kit.mushTurn === phaseNumber || (ultimateSkill?.id === "jesus" && Boolean(activeJesusUltimates[`${player}:${battlePersona.id}`]));
												const canReceiveTargetDrag = targetingDrag !== null && targetingDrag.sourcePlayer !== player;
												const canReceivePending =
													!isDefeated && battlePersona.kit.vapeTurn < phaseNumber && (canReceiveTargetDrag || (pendingAction?.kind === "kit-target" && pendingAction.allows(source, battlePersona.currentHp)));
												const isAimHovered = targetingDrag?.hoveredTarget?.player === player && targetingDrag.hoveredTarget.personaId === battlePersona.id;
												const isPointerHovered = canReceivePending && hoveredBattleTarget?.player === player && hoveredBattleTarget.personaId === battlePersona.id;
												const hpRatio = battlePersona.currentHp / battlePersona.maxHp;
												const personaName = (
													<>
														<strong>{persona.name}</strong>
														{battlePersona.inert && <b>{content.playtest.inert}</b>}
														{!isDefeated && (passive === "gabriel" || [firstSkill, secondSkill, ultimateSkill].some((skill) => skill?.id === "gabriel") || battlePersona.kit.eyes > 0) && <b>{battlePersona.kit.eyes} {content.ui.eyes}</b>}
														{!isDefeated && battlePersona.kit.vapeTurn >= phaseNumber && <b>{tr("Untargetable", "Inciblable")}</b>}
														{battlePersona.kit.edits.passive !== undefined && <b>{passive ? skillName({ id: passive, kind: "passive" }) : tr("No passive", "Sans passif")}</b>}
														{isDefeated && <b>{content.playtest.defeated}</b>}
														{!isDefeated && !battlePersona.inert && passive === "seb" && (
															<b>CRIT {attackCritChance(battlePersona.kit)}%</b>
														)}
														{!isDefeated && battleTeams[opponentOf(player)].some((enemy) => enemy.currentHp > 0 && enemy.kit.samuraiTarget === persona.id && enemy.kit.samuraiUntil >= phaseNumber) && (
															<b>{tr("Marked", "Marqué")} +50%</b>
														)}
														{!isDefeated && battlePersona.kit.copiedTenacityTurn === phaseNumber && (
															<b>{content.playtest.tenacity}</b>
														)}
														{!isDefeated && !battlePersona.inert && passive === "oscar" && (
															<b>{battlePersona.kit.foxUsed ? tr("Fox used", "Renard utilisé") : tr("Fox", "Renard")}</b>
														)}
														{!isDefeated && !battlePersona.inert && (passive === "xi" || ultimateSkill?.id === "xi") && (
															<b>
																{battlePersona.kit.credits} {tr("credits", "crédits")}
															</b>
														)}
														{!isDefeated && battlePersona.kit.stunTurns > 0 && <b>{tr("Stunned", "Étourdi")} {battlePersona.kit.stunTurns}</b>}
														{!isDefeated && persona.id !== "seb" && battlePersona.kit.gymCritPercent > 0 && <b>CRIT +{battlePersona.kit.gymCritPercent}%</b>}
														{!isDefeated && !battlePersona.inert && passive === "antoine" && activePlayer === player && <b>Grind +{battlePersona.kit.grindBonus}</b>}

														{!isDefeated && battlePersona.kit.attackBonusPercent > 0 && <b>+{battlePersona.kit.attackBonusPercent}%</b>}
													</>
												);
												return (
													<article
														className={`battle-persona${usesFullArt ? " is-full-art" : ""}${activePlayer !== player ? " is-turn-inactive" : ""}${battlePersona.inert ? " is-inert" : ""}${isDefeated ? " is-defeated" : ""}${canReceivePending ? " is-targetable" : ""}${isAimHovered ? " is-aim-hovered" : ""}${isPointerHovered ? " is-target-hovered" : ""}`}
														data-battle-player={player}
														data-battle-persona={battlePersona.id}
														onPointerEnter={() => {
															if (canReceivePending) setHoveredBattleTarget({ player, personaId: battlePersona.id });
														}}
														onPointerLeave={() => setHoveredBattleTarget((current) => (current?.player === player && current.personaId === battlePersona.id ? null : current))}
														key={battlePersona.id}
													>
														{battlePersona.hitFlash > 0 && <span className="battle-card-hit-flash" key={battlePersona.hitFlash} aria-hidden="true" />}
														{hasTunnel && <span className="battle-tunnel-aura" aria-hidden="true" />}
														{usesFullArt && <PersonaArtwork name={`${persona.asset}FullArt`} className="battle-persona-full-art-background" eager />}
														<button
															className="battle-persona-portrait"
															type="button"
															aria-label={(canReceivePending ? persona.name : replaceTokens(content.playtest.viewKit, { name: persona.name })) + (hasTunnel ? " · Tunnel" : "")}
															aria-describedby={canReceivePending && pendingAction ? "battle-target-instruction" : undefined}
															onClick={() => resolvePersonaSelection(player, battlePersona.id)}
														>
															<PersonaArtwork name={usesFullArt ? `${persona.asset}FullArt` : persona.asset} className="battle-persona-image" eager />
															<span className="battle-persona-fallback">{persona.name}</span>
															{hasTunnel && <span className="battle-tunnel-label">Tunnel</span>}
															{!isDefeated && battlePersona.kit.casinoTurn === phaseNumber && battlePersona.kit.casinoRoll !== 6 && (
																<span className="battle-bet">Bet · {battlePersona.kit.casinoRoll}{battlePersona.kit.casinoRoll === 4 && " · 60"}</span>
															)}
															{!isDefeated && battlePersona.kit.jackpotUntilPhase >= phaseNumber && (
																<span className="battle-bet is-jackpot" role="status">Jackpot 7 7 7</span>
															)}
															{!isDefeated && <DamageStatuses card={battlePersona} burnsLabel={content.playtest.burns} />}
															<span className="battle-persona-name">{personaName}</span>
														</button>
														<span className="battle-persona-tweak" aria-label={`${persona.tweak} ${content.ui.tweak}`}>
															<b>{productionFor(battlePersona)}</b>
														</span>
														<div className="battle-persona-controls">
															<div className="battle-persona-heading">{personaName}</div>
															<div className={`battle-hp${hpRatio <= 0.25 ? " is-critical" : hpRatio <= 0.5 ? " is-low" : ""}`} aria-label={`${battlePersona.currentHp} / ${battlePersona.maxHp} ${content.ui.hpShort}`}>
																<strong>
																	{battlePersona.currentHp} / {battlePersona.maxHp}
																</strong>
																<div className="battle-hp-track">
																	<span className="battle-hp-damage" style={{ width: `${(battlePersona.damageTrailHp / battlePersona.maxHp) * 100}%` }} />
																	<span className="battle-hp-current" style={{ width: `${hpRatio * 100}%` }} />
																</div>
															</div>
															<div className="battle-abilities">
																<button
																	className={`is-targeted${targetingDrag?.sourcePlayer === player && targetingDrag.sourcePersonaId === battlePersona.id ? " is-dragging" : ""}`}
																	type="button"
																	disabled={!canAct || !skillAvailable(firstSkill, abilityOneCost) || noGymPartner}
																	title={
																		abilityOneName
																	}
																	onPointerDown={hasImplementedKit ? undefined : (event) => beginTargetingDrag(event, player, battlePersona.id)}
																	onClick={() => {
																		if (suppressTargetClickRef.current) return;
																		if (isJesus && !battlePersona.kit.edits.ability1) {
																			requestJesusAbilityOne(player, battlePersona);
																			return;
																		}
																		if (isVictor && !battlePersona.kit.edits.ability1) {
																			requestVictorAbilityOne(player, battlePersona);
																			return;
																		}
																		if (hasNewKit || battlePersona.kit.edits.ability1) {
																			requestKitAbility(source, "ability1");
																			return;
																		}
																		chooseCombatTarget(
																			source,
																			"opponent",
																			(target) => {
																				if (payAbility(source, "ability1")) attackTarget(source, target, 25);
																			},
																			{ attack: true },
																		);
																	}}
																>
																	<span className="battle-ability-copy">
																		<strong>{abilityOneName}</strong>
																	</span>
																	<b className="battle-ability-cost">{costLabel("ability1", abilityOneCost)}</b>
																</button>
																<button
																	className="is-area"
																	type="button"
																	disabled={!canAct || !skillAvailable(secondSkill, abilityTwoCost)}
																	title={
																		abilityTwoName
																	}
																	onClick={() => {
																		if (isJesus && !battlePersona.kit.edits.ability2) requestJesusAbilityTwo(player, battlePersona);
																		else if (isVictor && !battlePersona.kit.edits.ability2) requestVictorAbilityTwo(player, battlePersona);
																		else if (hasNewKit || battlePersona.kit.edits.ability2) requestKitAbility(source, "ability2");
																		else if (payAbility(source, "ability2")) damageTeam(opposingPlayer, 15, source);
																	}}
																>
																	<span className="battle-ability-copy">
																		<strong>{abilityTwoName}</strong>
																	</span>
																	<b className="battle-ability-cost">{costLabel("ability2", abilityTwoCost)}</b>
																</button>
																<button
																	className="is-ultimate"
																	type="button"
																	aria-haspopup="dialog"
																	disabled={!canAct || !skillAvailable(ultimateSkill, ultimateCost) || ultimateDisabled}
																	title={ultimateName}
																	onClick={() => requestUltimate(source)}
																>
																	<span className="battle-ability-copy">
																		<strong>{ultimateName}</strong>
																	</span>
																	{ultimateCostLabel !== "0" && <b className="battle-ability-cost">{ultimateCostLabel}</b>}
																</button>
															</div>
														</div>
													</article>
												);
											})}
										</div>
									</div>
								</section>
							);
						})}
						<div className="battle-midline">
							<div className="battle-midline-center">
								<strong className="battle-versus" aria-hidden="true">
									VS
								</strong>
							</div>
							<footer className="battle-footer">
								<button className="battle-return" type="button" aria-haspopup="dialog" onClick={requestMainMenu}>
									{content.ui.return}
								</button>
								<button
									className={`battle-settings-toggle${settingsMenuOpen ? " is-open" : ""}`}
									type="button"
									aria-label={settingsMenuOpen ? content.ui.closeSettings : content.ui.openSettings}
									aria-expanded={settingsMenuOpen}
									onClick={() => setSettingsMenuOpen((open) => !open)}
								>
									Menu
								</button>
								{result !== null ? (
									<button className="end-turn-button" type="button" onClick={() => setReviewBoard(false)}>
										<span>{content.playtest.viewResult}</span>
									</button>
								) : (
									<>
										<button className="end-turn-button" type="button" disabled={boardLocked || (pendingAction?.kind === "kit-target" && pendingAction.required)} onClick={endTurn}>
											<span>{content.playtest.endTurn} {turnNumber}</span>
										</button>
										<button className="battle-surrender" type="button" aria-haspopup="dialog" disabled={boardLocked} onClick={() => requestMatchPrompt("surrender")}>
											{content.playtest.surrender}
										</button>
									</>
								)}
							</footer>
						</div>
					</div>
				</main>
			)}

			{skipTurn && <div role="status" className="battle-skip-notice">{content.playtest.noActions}</div>}
			{phase === "battle" && (
				<dialog
					ref={leaveMatchRef}
					className="battle-ultimate-backdrop"
					aria-labelledby="leave-match-title"
					aria-describedby={matchPrompt ? "leave-match-description" : undefined}
					onCancel={(event) => {
						event.preventDefault();
						if (result === null) setMatchPrompt(null);
					}}
					onClick={(event) => {
						if (event.target === event.currentTarget && result === null) setMatchPrompt(null);
					}}
				>
					<section className="battle-ultimate-panel battle-leave-confirmation">
						<h2 id="leave-match-title">
							{result === null ? content.playtest.leaveMatchTitle : result === "draw" ? content.playtest.drawMatch : replaceTokens(content.playtest.victory, { player: playerLabels[result] })}
						</h2>
						{matchPrompt && <p id="leave-match-description">{matchPrompt === "surrender" ? replaceTokens(content.playtest.surrenderMessage, { player: playerLabels[activePlayer] }) : content.playtest.leaveMatchMessage}</p>}
						<div className="battle-ultimate-actions">
							{matchPrompt && <button type="button" onClick={() => setMatchPrompt(null)}>{content.playtest.cancel}</button>}
							{result !== null && <button type="button" onClick={() => setReviewBoard(true)}>{content.playtest.showBoard}</button>}
							{matchPrompt === "surrender" ? (
								<button className="confirm" type="button" onClick={() => {
									setMatchPrompt(null);
									setSurrenderWinner(opponentOf(activePlayer));
								}}>{content.playtest.surrender}</button>
							) : (
								<button className="confirm" type="button" onClick={onMenu}>
									{result === null ? content.ui.return : content.playtest.returnToMenu}
								</button>
							)}
						</div>
					</section>
				</dialog>
			)}

			{targetingDrag && <TargetingTrail drag={targetingDrag} />}
			{tweakOrbs.length > 0 && <TweakOrbLayer orbs={tweakOrbs} />}
			{phase === "battle" && playedReaction && createPortal(
				<div className="reaction-reveal" role="status" key={playedReaction.key} onAnimationEnd={() => setReactionQueue((queue) => queue.slice(1))}>
					<span>{playerLabels[playedReaction.player]} · {content.playtest.reactions}</span>
					<ReactionFace card={playedReaction.card} content={content} />
				</div>,
				document.body,
			)}
			{objectPicker && (
				<CombatChoiceDialog
					title={`${playerLabels[objectPicker.player]} · ${tr("Object", "Objet")} ${objectPicker.slot + 1} / ${chosenObjects[objectPicker.player].length}`}
					description={chosenObjects[objectPicker.player][objectPicker.slot]
						? tr("Choose a replacement or swap two Objects.", "Remplacez cet Objet ou échangez deux Objets.")
						: tr("Choose a different Object for each slot.", "Choisissez un Objet différent par emplacement.")}
					cancelLabel={content.playtest.cancel}
					onCancel={() => setObjectPicker(null)}
				>
					{catalog.objects.map(({ id }) => {
						const details = content.bestiary.cards[id];
						const deck = chosenObjects[objectPicker.player];
						const selected = deck.includes(id);
						const canSwap = selected && deck[objectPicker.slot] && deck[objectPicker.slot] !== id;
						return (
							<button key={id} className="object-option" type="button" disabled={selected && !canSwap} onClick={() => chooseObject(id)}>
								<ObjectIcon id={id} />
								<strong>{details.name}</strong>
								<small>{details.description}</small>
								{selected && <span aria-hidden="true">{canSwap ? "⇄" : "✓"}</span>}
							</button>
						);
					})}
				</CombatChoiceDialog>
			)}
			{combatImpacts.length > 0 && <CombatImpactLayer impacts={combatImpacts} />}
			{combatChoice && (
				<CombatChoiceDialog
					key={combatChoice.title}
					title={combatChoice.title}
					description={combatChoice.description}
					mandatory={combatChoice.mandatory}
					cancelLabel={content.playtest.cancel}
					onCancel={() => {
						setCombatChoice(null);
						combatChoice.onCancel?.();
					}}
				>
					{combatChoice.options.map((option, index) => (
						<button
							key={index}
							type="button"
							autoFocus={index === combatChoice.options.findIndex((entry) => !entry.disabled)}
							disabled={option.disabled}
							onClick={() => {
								setCombatChoice(null);
								option.choose();
							}}
						>
							{option.label}
						</button>
					))}
				</CombatChoiceDialog>
			)}
			{showDeathReaction && deathReaction && equippedUltimateId(reactionPersona) !== "seb" && (
				<CombatChoiceDialog
					title={reactionPersona ? equippedName(reactionPersona, "ultimate") : ""}
					description={tr("Activate this Ultimate as a Reaction?", "Activer cet Ultime en Réaction ?")}
					cancelLabel={content.playtest.cancel}
					onCancel={() => updateKit(deathReaction, (kit) => ({ ...kit, deathReaction: false }))}
				>
					<button className="confirm" type="button" disabled={tweakPools[deathReaction.player] < deathReactionCost} onClick={() => resolveKitUltimate(deathReaction, true)}>
						{deathReactionCost ? `${content.playtest.ultimate} · ${deathReactionCost} ${content.ui.tweak}` : content.playtest.ultimate}
					</button>
				</CombatChoiceDialog>
			)}
			{combatRange && (
				<RangeChoiceDialog
					title={combatRange.title}
					description={combatRange.description}
					valueLabel={combatRange.label}
					unit={combatRange.label}
					confirmLabel={content.playtest.confirm}
					cancelLabel={content.playtest.cancel}
					min={combatRange.min}
					max={combatRange.max}
					onCancel={() => setCombatRange(null)}
					onConfirm={(value) => {
						setCombatRange(null);
						combatRange.confirm(value);
					}}
				/>
			)}
			{combatRoll && (
				<DiceRollOverlay
					key={combatRoll.id}
					initialCount={combatRoll.count}
					maxDice={combatRoll.count}
					allowCountChange={false}
					singleRoll
					requireResult
					showDamage={combatRoll.showDamage}
					damageMultiplier={combatRoll.damageMultiplier}
					labels={rollLabels(combatRoll.title, combatRoll.description, tr("Continue", "Continuer"))}
					onClose={() => {}}
					onResultContinue={(result) => {
						setCombatRoll(null);
						combatRoll.resolve(result);
					}}
				/>
			)}

			{victorRoll && (
				<DiceRollOverlay
					initialCount={3}
					maxDice={3}
					allowCountChange={false}
					singleRoll
					requireResult
					labels={{
						title: getAbilityName(content.personas.find((persona) => persona.id === "victor")!, "ability2", content.playtest.abilityTwo),
						description: content.playtest.victorRollDescription,
						diceCount: content.playtest.diceCount,
						decreaseDice: content.playtest.decreaseDice,
						increaseDice: content.playtest.increaseDice,
						rollDice: content.playtest.rollDice,
						rolling: content.playtest.rollingDice,
						rollAgain: content.playtest.rollAgain,
						total: content.playtest.diceTotal,
						damage: content.playtest.damageDealt,
						close: content.ui.close,
					}}
					onComplete={(result) => setVictorRoll((current) => (current ? { ...current, result } : current))}
					onClose={() => {
						const completedRoll = victorRoll;
						setVictorRoll(null);
						if (completedRoll.result) resolveVictorRoll(completedRoll);
					}}
				/>
			)}

			{personaPicker &&
				createPortal(
					<div
						className="persona-picker-backdrop"
						role="presentation"
						onPointerDown={(event) => {
							if (event.target === event.currentTarget) setPersonaPicker(null);
						}}
					>
						<section className="persona-picker-panel" role="dialog" aria-modal="true" aria-labelledby="persona-picker-title">
							<header className="persona-picker-header">
								<div>
									<span>{playerLabels[personaPicker.player]}</span>
									<h2 id="persona-picker-title">{replaceTokens(content.playtest.selectionCount, { count: selectedTeams[personaPicker.player].filter(Boolean).length })}</h2>
								</div>
								<button type="button" onClick={() => setPersonaPicker(null)}>
									{content.ui.close}
								</button>
							</header>
							<div className="persona-picker-grid">
								{content.personas.map((persona) => {
									const selected = selectedTeams[personaPicker.player].includes(persona.id);
									return (
										<article className={`persona-picker-card${selected ? " is-selected" : ""}`} key={persona.id}>
											<button className="persona-picker-select" type="button" disabled={Boolean(persona.placeholder)} onClick={() => selectPersonaForSlot(persona)}>
												<div className="persona-picker-art">
													<PersonaArtwork name={persona.asset} className="persona-picker-image" />
													<span>{persona.name}</span>
												</div>
												<strong>{persona.name}</strong>
												<span className="persona-picker-subclass">{persona.subclass}</span>
												<small>
													<span>
														{persona.health} {content.ui.hpShort}
													</span>
													<span>
														{persona.tweak} {content.ui.tweak}
													</span>
												</small>
											</button>
											<button className="persona-picker-details" type="button" aria-label={formatName(content.ui.viewPersonaSheet, persona.name)} onClick={() => setSelectedPersonaId(persona.id)}>
												{content.ui.viewSheet}
											</button>
										</article>
									);
								})}
							</div>
						</section>
					</div>,
					document.body,
				)}

			{ultimatePersona && <UltimateConfirmation persona={ultimatePersona} content={content} onConfirm={confirmUltimate} onReturn={() => setPendingUltimate(null)} />}

			{selectedPersona &&
				createPortal(
					<div
						className={`persona-dialog-backdrop${personaPicker ? " is-above-picker" : ""}`}
						role="presentation"
						onMouseDown={(event) => {
							if (event.target === event.currentTarget) setSelectedPersonaId(null);
						}}
					>
						<section className={phase === "battle" ? "persona-dialog is-battle-sheet" : "persona-dialog"} role="dialog" aria-modal="true" aria-label={formatName(content.ui.personaSheetFor, selectedPersona.name)}>
							<header className="persona-dialog-toolbar">
								<span>{content.ui.personaSheet}</span>
								<div className="persona-dialog-toolbar-actions">
									<MusicToggle muted={musicMuted} onToggle={onMusicToggle} content={content} />
									<LanguageToggle language={language} onChange={onLanguageChange} ariaLabel={content.ui.languageAria} />
									<button type="button" autoFocus onClick={() => setSelectedPersonaId(null)}>
										{content.ui.close}
									</button>
								</div>
							</header>
							<div className="persona-dialog-content">
								<PersonaCardView persona={selectedPersona} content={content} language={language} />
							</div>
						</section>
					</div>,
					document.body,
				)}
		</div>
	);
}

function Credits({ onMenu, content, language, onLanguageChange, musicMuted, onMusicToggle }: { onMenu: () => void; content: GameContent; language: Language; onLanguageChange: (language: Language) => void } & MusicControlProps) {
	return (
		<div className="page-view credits-view screen-enter">
			<ScreenHeader onMenu={onMenu} content={content} language={language} onLanguageChange={onLanguageChange} musicMuted={musicMuted} onMusicToggle={onMusicToggle} />
			<main className="credits-space">
				<article className="credits-copy">
					<header>
						<span>{content.credits.eyebrow}</span>
						<h2>{content.credits.title}</h2>
					</header>
					<div className="credits-body">
						{content.credits.paragraphs.map((paragraph) => (
							<p key={paragraph}>{paragraph}</p>
						))}
					</div>
					<aside className="credits-music" aria-label={content.credits.musicCredit.label}>
						<span>{content.credits.musicCredit.label}</span>
						<p>
							<a href={content.credits.musicCredit.url} target="_blank" rel="noreferrer">
								{content.credits.musicCredit.title}
							</a>{" "}
							{content.credits.musicCredit.by} <strong>{content.credits.musicCredit.author}</strong>
							{" · "}
							<a href={content.credits.musicCredit.licenseUrl} target="_blank" rel="noreferrer">
								{content.credits.musicCredit.license}
							</a>
						</p>
					</aside>
					<footer>
						<p>{content.credits.note}</p>
						<a href="mailto:andrei.bituleanu@umontreal.ca">{content.credits.contact}</a>
					</footer>
				</article>
			</main>
		</div>
	);
}

function RuleCardView({ card }: { card: RuleCard }) {
	return (
		<article className="rule-card">
			<h4>{card.title}</h4>
			{card.paragraphs.map((paragraph) => (
				<p key={paragraph}>{paragraph}</p>
			))}
			{card.points && (
				<ul>
					{card.points.map((point) => (
						<li key={point.term}>
							<strong>{point.term}</strong> {point.text}
						</li>
					))}
				</ul>
			)}
			{card.callout && (
				<div className="rule-callout">
					<strong>{card.callout.title}</strong>
					<p>{card.callout.text}</p>
				</div>
			)}
			{card.note && <div className="rule-note">{card.note}</div>}
		</article>
	);
}

function Rules({ onMenu, content, language, onLanguageChange, musicMuted, onMusicToggle }: { onMenu: () => void; content: GameContent; language: Language; onLanguageChange: (language: Language) => void } & MusicControlProps) {
	const { cardTypes, duoBuilding, turn, reactions, lexicon } = content.rules.sections;
	const ruleIndex = [cardTypes, duoBuilding, turn, reactions, lexicon];

	return (
		<div className="page-view screen-enter">
			<ScreenHeader onMenu={onMenu} content={content} language={language} onLanguageChange={onLanguageChange} musicMuted={musicMuted} onMusicToggle={onMusicToggle} />

			<main className="content-shell rules-layout">
				<aside className="rules-index" aria-label={content.ui.ruleSectionsAria}>
					<p className="index-title">{content.rules.title}</p>
					{ruleIndex.map((section) => (
						<a href={`#${section.id}`} key={section.id}>
							{section.title}
						</a>
					))}
				</aside>

				<div className="rulebook">
					<header className="page-title">
						<p>{content.rules.eyebrow}</p>
						<h2>{content.rules.title}</h2>
					</header>

					<section className="rule-section" id={cardTypes.id}>
						<div className="section-number">{cardTypes.number}</div>
						<div className="section-copy">
							<h3>{cardTypes.title}</h3>
							{cardTypes.cards.map((card) => (
								<RuleCardView card={card} key={card.title} />
							))}
						</div>
					</section>

					<section className="rule-section" id={duoBuilding.id}>
						<div className="section-number">{duoBuilding.number}</div>
						<div className="section-copy">
							<h3>{duoBuilding.title}</h3>
							<p className="section-intro">{duoBuilding.intro}</p>
							<div className="strategy-grid">
								{duoBuilding.strategies.map((strategy) => (
									<article className="strategy-card" key={strategy.label}>
										<span>{strategy.label}</span>
										<h4>{strategy.title}</h4>
										<p>{strategy.text}</p>
									</article>
								))}
							</div>
						</div>
					</section>

					<section className="rule-section" id={turn.id}>
						<div className="section-number">{turn.number}</div>
						<div className="section-copy">
							<h3>{turn.title}</h3>
							<p className="section-intro">{turn.intro}</p>
							<ol className="phase-list">
								{turn.phases.map((phase) => (
									<li key={phase.number}>
										<div className="phase-marker">{phase.number}</div>
										<div>
											<h4>{phase.title}</h4>
											<p>{phase.text}</p>
											{phase.items && (
												<ul>
													{phase.items.map((item) => (
														<li key={item}>{item}</li>
													))}
												</ul>
											)}
											{phase.note && <div className="rule-note">{phase.note}</div>}
										</div>
									</li>
								))}
							</ol>
						</div>
					</section>

					<section className="rule-section" id={reactions.id}>
						<div className="section-number">{reactions.number}</div>
						<div className="section-copy">
							<h3>{reactions.title}</h3>
							<div className="reaction-uses">
								{reactions.uses.map((use) => (
									<article key={use.label}>
										<span>{use.label}</span>
										<p>{use.text}</p>
									</article>
								))}
							</div>
						</div>
					</section>

					<section className="rule-section" id={lexicon.id}>
						<div className="section-number">{lexicon.number}</div>
						<div className="section-copy">
							<h3>{lexicon.title}</h3>
							<dl className="lexicon-list">
								{lexicon.entries.map((entry) => (
									<div key={entry.term}>
										<dt>{entry.term}</dt>
										<dd>{entry.definition}</dd>
									</div>
								))}
							</dl>
						</div>
					</section>
				</div>
			</main>
		</div>
	);
}

type PersonaArtworkProps = {
	name: string;
	className: string;
	eager?: boolean;
	onAvailabilityChange?: (isAvailable: boolean) => void;
};

function PersonaArtwork(props: PersonaArtworkProps) {
	return <PersonaImage key={props.name} {...props} />;
}

const artworkRetryDelays = [500, 2000];

function PersonaImage({ name, className, eager = false, onAvailabilityChange }: PersonaArtworkProps) {
	const imageRef = useRef<HTMLImageElement>(null);
	const [attempt, setAttempt] = useState(0);
	const [status, setStatus] = useState<"loading" | "loaded" | "failed">("loading");
	const finish = useEffectEvent((loaded: boolean) => {
		setStatus(loaded ? "loaded" : "failed");
		onAvailabilityChange?.(loaded);
	});

	useEffect(() => {
		const image = imageRef.current;
		if (!image || status !== "loading") return;
		let timer: number | undefined;
		let observer: IntersectionObserver | undefined;

		const cleanup = () => {
			window.clearTimeout(timer);
			observer?.disconnect();
			image.removeEventListener("load", checkImage);
			image.removeEventListener("error", checkImage);
		};

		function checkImage() {
			if (!image?.complete) return;
			cleanup();
			if (image.naturalWidth > 0 || attempt === artworkRetryDelays.length) {
				finish(image.naturalWidth > 0);
				return;
			}
			// Spread failed roster requests out instead of repeating the whole burst.
			timer = window.setTimeout(() => setAttempt(attempt + 1), artworkRetryDelays[attempt] + Math.random() * 300);
		}

		image.addEventListener("load", checkImage);
		image.addEventListener("error", checkImage);
		// A cached image can finish before React attaches its listeners.
		if (image.complete) checkImage();
		else if (attempt < artworkRetryDelays.length) {
			const watch = () => {
				timer = window.setTimeout(() => {
					if (image.complete) checkImage();
					else setAttempt(attempt + 1);
				}, 15000);
			};
			// Lazy images may wait offscreen indefinitely before the browser requests them.
			if (eager || attempt > 0 || typeof IntersectionObserver === "undefined") watch();
			else {
				observer = new IntersectionObserver(([entry]) => {
					if (!entry.isIntersecting) return;
					observer?.disconnect();
					watch();
				});
				observer.observe(image);
			}
		}
		return cleanup;
	}, [attempt, eager, status]);

	if (status === "failed") return null;

	return (
		<img
			ref={imageRef}
			key={attempt}
			className={`${className}${status === "loaded" ? " is-loaded" : ""}`}
			src={`/${encodeURIComponent(name)}.png${attempt ? `?retry=${attempt}` : ""}`}
			alt=""
			draggable={false}
			loading={eager || attempt > 0 ? "eager" : "lazy"}
			decoding="async"
		/>
	);
}

function PersonaCardView({ persona, content, language }: { persona: Persona; content: GameContent; language: Language }) {
	const [hasArtwork, setHasArtwork] = useState(false);
	const [hasFullArt, setHasFullArt] = useState(false);
	const [artView, setArtView] = useState<"portrait" | "fullArt">("portrait");
	const swipeStartX = useRef<number | null>(null);
	const isFullArtVisible = hasFullArt && artView === "fullArt";

	return (
		<article className={`persona-card${hasArtwork ? " has-artwork" : ""}${hasFullArt ? " has-full-art" : ""}${isFullArtVisible ? " is-full-art" : ""}`} data-persona={persona.id} lang={language}>
			<header className="persona-card-header">
				<div
					className="persona-card-artwork"
					onPointerDown={(event) => {
						if (!hasFullArt || (event.pointerType === "mouse" && event.button !== 0)) return;
						swipeStartX.current = event.clientX;
						event.currentTarget.setPointerCapture(event.pointerId);
					}}
					onPointerUp={(event) => {
						if (swipeStartX.current === null) return;
						const swipeDistance = event.clientX - swipeStartX.current;
						swipeStartX.current = null;

						if (Math.abs(swipeDistance) >= 40) setArtView(swipeDistance < 0 ? "fullArt" : "portrait");
						if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
					}}
					onPointerCancel={() => {
						swipeStartX.current = null;
					}}
				>
					<PersonaArtwork name={persona.asset} className="persona-detail-image" eager onAvailabilityChange={setHasArtwork} />
					<PersonaArtwork name={`${persona.asset}FullArt`} className="persona-full-art-image" eager onAvailabilityChange={setHasFullArt} />

					<div className="persona-art-switch" role="group" aria-label={formatName(content.ui.artworksFor, persona.name)} onPointerDown={(event) => event.stopPropagation()}>
						<button type="button" aria-pressed={!isFullArtVisible} className={!isFullArtVisible ? "active" : ""} onClick={() => setArtView("portrait")}>
							{content.ui.portrait}
						</button>
						<button type="button" disabled={!hasFullArt} aria-pressed={isFullArtVisible} className={isFullArtVisible ? "active" : ""} onClick={() => setArtView("fullArt")}>
							{content.ui.fullArt}
						</button>
					</div>
				</div>

				<div className="persona-card-profile">
					<span className="persona-card-kicker">{content.ui.persona}</span>
					<h3>{persona.name}</h3>
					<div className="persona-stats">
						<div>
							<span>{content.ui.healthPoints}</span>
							<strong>{persona.health}</strong>
						</div>
						<div>
							<span>{content.ui.tweak}</span>
							<strong>{persona.tweak}</strong>
						</div>
					</div>
				</div>
			</header>

			<div className="persona-card-details">
				<div className="persona-abilities">
					{persona.abilities.map((ability) => (
						<section className={`persona-ability${ability.kind === "ultimate" ? " is-ultimate" : ability.kind === "passive" ? " is-passive" : ""}`} key={`${persona.id}-${ability.kind}`}>
							<header className="persona-ability-heading">
								<span>{ability.label}</span>
								<h4>{ability.name}</h4>
								{ability.cost && <b>{ability.cost}</b>}
							</header>

							<AbilityDescription ability={ability} content={content} />
						</section>
					))}
				</div>

				<footer className={`persona-inert${persona.becomesInert === false ? " stays-active" : ""}`}>
					<span>{content.ui.afterUltimate}</span>
					<strong>{ultimateAftermath(persona, content)}</strong>
				</footer>
			</div>
		</article>
	);
}

function PersonaTile({ persona, onSelect, content }: { persona: Persona; onSelect: (personaId: string) => void; content: GameContent }) {
	const [hasArtwork, setHasArtwork] = useState(false);

	return (
		<button
			className={`persona-tile${hasArtwork ? " has-artwork" : ""}${persona.placeholder ? " is-placeholder" : ""}`}
			data-persona={persona.id}
			type="button"
			aria-label={persona.placeholder ? `${persona.name}, ${content.ui.personaComingSoon}` : formatName(content.ui.viewPersonaSheet, persona.name)}
			disabled={persona.placeholder}
			onClick={() => onSelect(persona.id)}
		>
			<div className="persona-tile-visual" aria-hidden="true">
				<PersonaArtwork name={persona.asset} className="persona-tile-image" onAvailabilityChange={setHasArtwork} />
				<span className="persona-name-fallback">{persona.name}</span>
				{persona.placeholder ? (
					<div className="persona-tile-placeholder">{content.ui.personaComingSoon}</div>
				) : (
					<div className="persona-tile-stats">
						<span>
							<b>{persona.health}</b> {content.ui.hpShort}
						</span>
						<span>
							<b>{persona.tweak}</b> {content.ui.tweak}
						</span>
					</div>
				)}
			</div>
			<div className="persona-tile-copy">
				<strong>{persona.name}</strong>
				<span>{persona.placeholder ? content.ui.comingSoon : content.ui.viewSheet}</span>
			</div>
		</button>
	);
}

function Bestiary({ onMenu, content, language, onLanguageChange, musicMuted, onMusicToggle }: { onMenu: () => void; content: GameContent; language: Language; onLanguageChange: (language: Language) => void } & MusicControlProps) {
	const [section, setSection] = useState<BestiarySection>("personas");
	const [personaView, setPersonaView] = useState<"grouped" | "all">("grouped");
	const [synergyToneFilter, setSynergyToneFilter] = useState<SynergyTone | "all">("all");
	const [synergyPersonaFilter, setSynergyPersonaFilter] = useState("all");
	const [selectedPersonaId, setSelectedPersonaId] = useState<string | null>(null);
	const selectedPersona = selectedPersonaId ? (content.personas.find((persona) => persona.id === selectedPersonaId) ?? null) : null;
	const synergyPersonaNames = Array.from(new Set(content.bestiary.synergies.flatMap((category) => category.synergies.flatMap((synergy) => synergy.personas.map((persona) => persona.name))))).sort((firstName, secondName) =>
		firstName.localeCompare(secondName, language),
	);
	const visibleSynergyCategories = content.bestiary.synergies
		.filter((category) => synergyToneFilter === "all" || category.tone === synergyToneFilter)
		.map((category) => ({
			...category,
			synergies: category.synergies.filter((synergy) => synergyPersonaFilter === "all" || synergy.personas.some((persona) => persona.name === synergyPersonaFilter)),
		}))
		.filter((category) => category.synergies.length > 0);

	useEffect(() => {
		if (!selectedPersonaId) return;

		const previousOverflow = document.body.style.overflow;
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key === "Escape") setSelectedPersonaId(null);
		};

		document.body.style.overflow = "hidden";
		window.addEventListener("keydown", closeOnEscape);

		return () => {
			document.body.style.overflow = previousOverflow;
			window.removeEventListener("keydown", closeOnEscape);
		};
	}, [selectedPersonaId]);

	const selectSection = (nextSection: BestiarySection) => {
		setSelectedPersonaId(null);
		setSection(nextSection);
	};

	return (
		<div className="page-view screen-enter">
			<ScreenHeader onMenu={onMenu} content={content} language={language} onLanguageChange={onLanguageChange} musicMuted={musicMuted} onMusicToggle={onMusicToggle} />

			<main className="content-shell bestiary-shell">
				<header className="page-title bestiary-title">
					<p>{content.bestiary.eyebrow}</p>
					<h2>{content.bestiary.title}</h2>
				</header>

				<div className="bestiary-tabs" role="tablist" aria-label={content.ui.bestiarySectionsAria}>
					{content.bestiary.tabs.map((item) => (
						<button key={item.id} type="button" role="tab" aria-selected={section === item.id} className={section === item.id ? "active" : ""} onClick={() => selectSection(item.id)}>
							{item.label}
						</button>
					))}
				</div>

				<section className="bestiary-content" role="tabpanel" key={section}>
					{section === "personas" && (
						<div className="persona-browser">
							<div className="persona-view-switch" role="group" aria-label={content.bestiary.personaView.ariaLabel}>
								<button type="button" className={personaView === "grouped" ? "active" : ""} aria-pressed={personaView === "grouped"} onClick={() => setPersonaView("grouped")}>
									{content.bestiary.personaView.grouped}
								</button>
								<button type="button" className={personaView === "all" ? "active" : ""} aria-pressed={personaView === "all"} onClick={() => setPersonaView("all")}>
									{content.bestiary.personaView.all}
								</button>
							</div>

							{personaView === "grouped" ? (
								<div className="persona-subclasses">
									{content.bestiary.personaGroups.map((group) => (
										<section className={`persona-subclass is-${group.id}`} key={group.id}>
											<header className="persona-subclass-heading">
												<h3>{group.label}</h3>
												<span aria-hidden="true" />
											</header>
											<div className="persona-grid">
												{content.personas
													.filter((persona) => persona.subclass === group.id)
													.sort((firstPersona, secondPersona) => group.personaIds.indexOf(firstPersona.id) - group.personaIds.indexOf(secondPersona.id))
													.map((persona) => (
														<PersonaTile persona={persona} onSelect={setSelectedPersonaId} content={content} key={persona.id} />
													))}
											</div>
										</section>
									))}
								</div>
							) : (
								<div className="persona-grid persona-grid-all">
									{content.personas.map((persona) => (
										<PersonaTile persona={persona} onSelect={setSelectedPersonaId} content={content} key={persona.id} />
									))}
								</div>
							)}
						</div>
					)}

					{(section === "objects" || section === "reactions") && <BestiaryCards section={section} bestiary={content.bestiary} />}

					{section === "synergies" && (
						<div className="synergy-browser">
							<div className="synergy-controls">
								<div className="synergy-tone-filter" role="group" aria-label={content.bestiary.synergyFilters.ariaLabel}>
									{(
										[
											{ value: "all", label: content.bestiary.synergyFilters.allTypes },
											{ value: "synergistic", label: content.bestiary.synergyFilters.synergistic },
											{ value: "antagonistic", label: content.bestiary.synergyFilters.antagonistic },
										] as const
									).map((filter) => (
										<button key={filter.value} type="button" data-tone={filter.value} className={synergyToneFilter === filter.value ? "active" : ""} aria-pressed={synergyToneFilter === filter.value} onClick={() => setSynergyToneFilter(filter.value)}>
											{filter.label}
										</button>
									))}
								</div>

								<label className="synergy-persona-filter">
									<span>{content.bestiary.synergyFilters.personaLabel}</span>
									<span className="synergy-select-wrap">
										<select value={synergyPersonaFilter} onChange={(event) => setSynergyPersonaFilter(event.target.value)}>
											<option value="all">{content.bestiary.synergyFilters.allPersonas}</option>
											{synergyPersonaNames.map((personaName) => (
												<option value={personaName} key={personaName}>
													{personaName}
												</option>
											))}
										</select>
									</span>
								</label>
							</div>

							{visibleSynergyCategories.length > 0 ? (
								<div className="synergy-board">
									{visibleSynergyCategories.map((category) => (
										<section className={`synergy-category is-${category.tone}`} key={category.tone}>
											<header className="synergy-category-heading">
												<div>
													<span>{category.label}</span>
													<h3>{category.title}</h3>
												</div>
												<p>{category.description}</p>
											</header>

											<div className="synergy-grid">
												{category.synergies.map((synergy) => (
													<article className="synergy-card" key={synergy.personas.map((persona) => persona.name).join("-")} tabIndex={0}>
														<div className="synergy-pair">
															{synergy.personas.map((persona, index) => {
																const personaRecord = content.personas.find((candidate) => (persona.id ? candidate.id === persona.id : candidate.name === persona.name));

																return (
																	<div className="synergy-persona" data-persona={personaRecord?.id} key={persona.name}>
																		<PersonaArtwork name={personaRecord?.asset ?? persona.name} className="synergy-persona-image" />
																		<i className="synergy-persona-fallback" aria-hidden="true"></i>
																		<div className="synergy-persona-copy">
																			<span>{persona.role}</span>
																			<strong>{persona.name}</strong>
																		</div>
																		{index === 0 && <b aria-hidden="true">&amp;</b>}
																	</div>
																);
															})}
														</div>

														<div className="synergy-panel">
															<div className="synergy-result">
																<span>{category.tone === "synergistic" ? content.ui.fusion : content.ui.carryBuff}</span>
																<p>{synergy.result}</p>
															</div>

															{category.tone === "antagonistic" && (
																<div className="synergy-nerf">
																	<span>{content.ui.supportNerf}</span>
																	<p>{synergy.interaction}</p>
																</div>
															)}
														</div>
													</article>
												))}
											</div>
										</section>
									))}
								</div>
							) : (
								<p className="synergy-empty-state" role="status">
									{content.bestiary.synergyFilters.noResults}
								</p>
							)}
						</div>
					)}
				</section>
			</main>

			{selectedPersona &&
				createPortal(
					<div
						className="persona-dialog-backdrop"
						role="presentation"
						onMouseDown={(event) => {
							if (event.target === event.currentTarget) setSelectedPersonaId(null);
						}}
					>
						<section className="persona-dialog" role="dialog" aria-modal="true" aria-label={formatName(content.ui.personaSheetFor, selectedPersona.name)}>
							<header className="persona-dialog-toolbar">
								<span>{content.ui.personaSheet}</span>
								<div className="persona-dialog-toolbar-actions">
									<MusicToggle muted={musicMuted} onToggle={onMusicToggle} content={content} />
									<LanguageToggle language={language} onChange={onLanguageChange} ariaLabel={content.ui.languageAria} />
									<button type="button" autoFocus onClick={() => setSelectedPersonaId(null)}>
										{content.ui.close}
									</button>
								</div>
							</header>
							<div className="persona-dialog-content">
								<PersonaCardView persona={selectedPersona} content={content} language={language} />
							</div>
						</section>
					</div>,
					document.body,
				)}
		</div>
	);
}

function App() {
	const [view, setView] = useState<View>("menu");
	const audioRef = useRef<HTMLAudioElement>(null);
	const [musicMuted, setMusicMuted] = useState(() => window.localStorage.getItem("duality-music-muted") === "true");
	const [language, setLanguage] = useState<Language>(() => {
		const storedLanguage = window.localStorage.getItem("tweaka-language");
		if (storedLanguage === "en" || storedLanguage === "fr") return storedLanguage;
		return window.navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en";
	});
	const content = contentByLanguage[language];

	useEffect(() => {
		document.documentElement.lang = language;
		window.localStorage.setItem("tweaka-language", language);
	}, [language]);

	useEffect(() => {
		const scrollLockClass = "is-main-menu-open";
		const isMenuOpen = view === "menu";
		const root = document.documentElement;
		const viewport = window.visualViewport;
		const syncMenuViewport = () => {
			const viewportHeight = viewport?.height ?? window.innerHeight;
			root.style.setProperty("--menu-viewport-height", `${Math.round(viewportHeight)}px`);
		};
		const preventMenuOverscroll = (event: TouchEvent) => {
			if (event.touches.length === 1) event.preventDefault();
		};

		root.classList.toggle(scrollLockClass, isMenuOpen);
		document.body.classList.toggle(scrollLockClass, isMenuOpen);

		if (isMenuOpen) {
			syncMenuViewport();
			window.scrollTo(0, 0);
			window.addEventListener("resize", syncMenuViewport);
			viewport?.addEventListener("resize", syncMenuViewport);
			viewport?.addEventListener("scroll", syncMenuViewport);
			document.addEventListener("touchmove", preventMenuOverscroll, { passive: false });
		}

		return () => {
			root.classList.remove(scrollLockClass);
			document.body.classList.remove(scrollLockClass);
			window.removeEventListener("resize", syncMenuViewport);
			viewport?.removeEventListener("resize", syncMenuViewport);
			viewport?.removeEventListener("scroll", syncMenuViewport);
			document.removeEventListener("touchmove", preventMenuOverscroll);
		};
	}, [view]);

	useEffect(() => {
		const audio = audioRef.current;
		if (!audio) return;

		audio.volume = 0.28;
		audio.muted = false;
		window.localStorage.setItem("duality-music-muted", String(musicMuted));
		if (musicMuted) audio.pause();
		else safelyPlay(audio);
	}, [musicMuted]);

	useEffect(() => {
		const unlockAudio = () => {
			const audio = audioRef.current;
			if (audio && !musicMuted) safelyPlay(audio);
			window.removeEventListener("pointerdown", unlockAudio);
			window.removeEventListener("keydown", unlockAudio);
		};

		window.addEventListener("pointerdown", unlockAudio, { once: true });
		window.addEventListener("keydown", unlockAudio, { once: true });

		return () => {
			window.removeEventListener("pointerdown", unlockAudio);
			window.removeEventListener("keydown", unlockAudio);
		};
	}, [musicMuted]);

	const toggleMusic = () => {
		const nextMuted = !musicMuted;
		const audio = audioRef.current;

		if (audio) {
			if (nextMuted) audio.pause();
			else safelyPlay(audio);
		}

		setMusicMuted(nextMuted);
	};

	return (
		<div className="game-shell">
			<audio ref={audioRef} src={backgroundMusic} loop preload="auto" aria-hidden="true" />
			<div className="background-glow background-glow-left" aria-hidden="true" />
			<div className="background-glow background-glow-right" aria-hidden="true" />
			<div className="grain" aria-hidden="true" />

			{view === "menu" && <MainMenu onSelect={setView} content={content} language={language} onLanguageChange={setLanguage} musicMuted={musicMuted} onMusicToggle={toggleMusic} />}
			{view === "play" && <Play onMenu={() => setView("menu")} content={content} language={language} onLanguageChange={setLanguage} musicMuted={musicMuted} onMusicToggle={toggleMusic} />}
			{view === "rules" && <Rules onMenu={() => setView("menu")} content={content} language={language} onLanguageChange={setLanguage} musicMuted={musicMuted} onMusicToggle={toggleMusic} />}
			{view === "bestiary" && <Bestiary onMenu={() => setView("menu")} content={content} language={language} onLanguageChange={setLanguage} musicMuted={musicMuted} onMusicToggle={toggleMusic} />}
			{view === "credits" && <Credits onMenu={() => setView("menu")} content={content} language={language} onLanguageChange={setLanguage} musicMuted={musicMuted} onMusicToggle={toggleMusic} />}
		</div>
	);
}

export default App;
