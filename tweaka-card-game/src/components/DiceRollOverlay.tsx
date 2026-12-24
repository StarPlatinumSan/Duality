import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import "./DiceRollOverlay.css";

const MIN_DICE = 1;
const DEFAULT_MAX_DICE = 20;
const ROLL_DURATION = 640;
const SETTLE_DELAY = 72;

const pipPositions: Record<number, number[]> = {
	1: [4],
	2: [0, 8],
	3: [0, 4, 8],
	4: [0, 2, 6, 8],
	5: [0, 2, 4, 6, 8],
	6: [0, 2, 3, 5, 6, 8],
};

export type DiceRollResult = {
	rolls: number[];
	total: number;
	damage: number;
};

export type DiceRollLabels = {
	title: string;
	description: string;
	diceCount: string;
	decreaseDice: string;
	increaseDice: string;
	rollDice: string;
	rolling: string;
	rollAgain: string;
	total: string;
	damage: string;
	close: string;
};

type DiceRollOverlayProps = {
	labels: DiceRollLabels;
	onClose: () => void;
	initialCount?: number;
	maxDice?: number;
	damageMultiplier?: number;
	damageBonus?: number;
	calculateDamage?: (rolls: number[]) => number;
	allowCountChange?: boolean;
	singleRoll?: boolean;
	requireResult?: boolean;
	onComplete?: (result: DiceRollResult) => void;
	onResultContinue?: (result: DiceRollResult) => void;
	showDamage?: boolean;
	random?: () => number;
};

type RollPhase = "ready" | "rolling" | "result";

function clampDiceCount(count: number, maxDice: number) {
	return Math.min(maxDice, Math.max(MIN_DICE, Math.floor(count)));
}

function rollD6(random: () => number) {
	const value = random();
	return Math.min(6, Math.max(1, Math.floor(value * 6) + 1));
}

function replaceCount(template: string, count: number) {
	return template.replace("{count}", String(count));
}

function DiceFace({ value, rolling, settled, index }: { value: number; rolling: boolean; settled: boolean; index: number }) {
	const style = { "--dice-index": index } as CSSProperties;
	const activePips = pipPositions[value] ?? pipPositions[1];

	return (
		<div className={`dice-roll-face${rolling ? " is-rolling" : ""}${settled ? " is-settled" : ""}`} style={style} aria-hidden="true">
			{Array.from({ length: 9 }, (_, pipIndex) => (
				<span className={activePips.includes(pipIndex) ? "is-visible" : ""} key={pipIndex} />
			))}
		</div>
	);
}

export default function DiceRollOverlay({
	labels,
	onClose,
	initialCount = 1,
	maxDice = DEFAULT_MAX_DICE,
	damageMultiplier = 1,
	damageBonus = 0,
	calculateDamage,
	allowCountChange = true,
	singleRoll = false,
	requireResult = false,
	onComplete,
	onResultContinue,
	showDamage = true,
	random = Math.random,
}: DiceRollOverlayProps) {
	const titleId = useId();
	const descriptionId = useId();
	const timersRef = useRef<number[]>([]);
	const settledCountRef = useRef(0);
	const phaseRef = useRef<RollPhase>("ready");
	const safeMaxDice = Math.max(MIN_DICE, Math.floor(maxDice));
	const [diceCount, setDiceCount] = useState(() => clampDiceCount(initialCount, safeMaxDice));
	const [phase, setPhase] = useState<RollPhase>("ready");
	const [displayRolls, setDisplayRolls] = useState<number[]>(() => Array.from({ length: clampDiceCount(initialCount, safeMaxDice) }, () => 1));
	const [result, setResult] = useState<DiceRollResult | null>(null);
	const [settledCount, setSettledCount] = useState(0);

	const clearTimers = () => {
		timersRef.current.forEach((timer) => window.clearTimeout(timer));
		timersRef.current = [];
	};

	useEffect(() => {
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key === "Escape" && (!requireResult || phaseRef.current === "result")) closeRoll();
		};
		window.addEventListener("keydown", closeOnEscape);
		return () => window.removeEventListener("keydown", closeOnEscape);
	});

	useEffect(() => () => {
		timersRef.current.forEach((timer) => window.clearTimeout(timer));
		timersRef.current = [];
	}, []);

	const changeDiceCount = (change: number) => {
		if (phase === "rolling") return;
		const nextCount = clampDiceCount(diceCount + change, safeMaxDice);
		setDiceCount(nextCount);
		setDisplayRolls(Array.from({ length: nextCount }, () => 1));
		setResult(null);
		phaseRef.current = "ready";
		setPhase("ready");
		settledCountRef.current = 0;
		setSettledCount(0);
	};

	const finishRoll = (rolls: number[]) => {
		const total = rolls.reduce((sum, roll) => sum + roll, 0);
		const damage = Math.max(0, calculateDamage ? calculateDamage(rolls) : total * damageMultiplier + damageBonus);
		const nextResult = { rolls, total, damage };
		settledCountRef.current = rolls.length;
		setSettledCount(rolls.length);
		setDisplayRolls(rolls);
		setResult(nextResult);
		phaseRef.current = "result";
		setPhase("result");
		onComplete?.(nextResult);
	};

	const startRoll = () => {
		clearTimers();
		const rolls = Array.from({ length: diceCount }, () => rollD6(random));
		const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		setResult(null);
		phaseRef.current = "rolling";
		setPhase("rolling");
		setDisplayRolls(Array.from({ length: diceCount }, () => rollD6(random)));
		settledCountRef.current = 0;
		setSettledCount(0);

		if (reduceMotion) {
			finishRoll(rolls);
			return;
		}

		const shuffleTimer = window.setInterval(() => {
			setDisplayRolls((current) => current.map((value, index) => (index < settledCountRef.current ? value : rollD6(random))));
		}, 72);
		timersRef.current.push(shuffleTimer);

		const settleDelay = Math.min(SETTLE_DELAY, 850 / diceCount);
		rolls.forEach((roll, index) => {
			const settleTimer = window.setTimeout(() => {
				settledCountRef.current = index + 1;
				setSettledCount(index + 1);
				setDisplayRolls((current) => current.map((value, rollIndex) => (rollIndex === index ? roll : value)));
			}, ROLL_DURATION + index * settleDelay);
			timersRef.current.push(settleTimer);
		});

		const finishTimer = window.setTimeout(() => {
			window.clearInterval(shuffleTimer);
			finishRoll(rolls);
		}, ROLL_DURATION + diceCount * settleDelay + 120);
		timersRef.current.push(finishTimer);
	};

	const rollBreakdown = result?.rolls.join(" + ") ?? "";
	function closeRoll() {
		if (onResultContinue && result) onResultContinue(result);
		else onClose();
	}

	return createPortal(
		<div
			className="dice-roll-backdrop"
			role="presentation"
			onPointerDown={(event) => {
				if (event.target === event.currentTarget && (!requireResult || phase === "result")) closeRoll();
			}}
		>
			<section className={`dice-roll-panel is-${phase}`} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}>
				<header className="dice-roll-header">
					<h2 id={titleId}>{labels.title}</h2>
					<button type="button" disabled={requireResult && phase !== "result"} aria-label={labels.close} title={labels.close} onClick={closeRoll}>
						<svg viewBox="0 0 24 24" aria-hidden="true">
							<path d="m6 6 12 12M18 6 6 18" />
						</svg>
					</button>
				</header>

				<p className="dice-roll-description" id={descriptionId}>
					{labels.description}
				</p>

				<div className="dice-roll-stage">
					<div className="dice-roll-faces" aria-hidden="true">
						{displayRolls.map((value, index) => (
							<DiceFace value={value} rolling={phase === "rolling" && index >= settledCount} settled={phase === "result" || (phase === "rolling" && index < settledCount)} index={index} key={index} />
						))}
					</div>

					<div className="dice-roll-live" aria-live="polite" aria-atomic="true">
						{phase === "rolling" && <strong>{labels.rolling}</strong>}
						{result && (
							<div className="dice-roll-result">
								<span>{rollBreakdown}</span>
								<div>
									<span>{labels.total}</span>
									<strong>{result.total}</strong>
								</div>
								{showDamage && <div>
									<span>{labels.damage}</span>
									<strong>{result.damage}</strong>
								</div>}
							</div>
						)}
					</div>
				</div>

				<footer className={`dice-roll-controls${allowCountChange ? "" : " is-simple"}`}>
					{allowCountChange && <div className="dice-count-control" aria-label={labels.diceCount}>
						<button type="button" disabled={!allowCountChange || phase === "rolling" || diceCount <= MIN_DICE} aria-label={labels.decreaseDice} onClick={() => changeDiceCount(-1)}>
							−
						</button>
						<div>
							<strong>{diceCount}d6</strong>
							<span>{labels.diceCount}</span>
						</div>
						<button type="button" disabled={!allowCountChange || phase === "rolling" || diceCount >= safeMaxDice} aria-label={labels.increaseDice} onClick={() => changeDiceCount(1)}>
							+
						</button>
					</div>}

					<button className="dice-roll-action" type="button" disabled={phase === "rolling"} autoFocus onClick={phase === "result" && singleRoll ? closeRoll : startRoll}>
						{phase === "result" ? (singleRoll ? labels.close : labels.rollAgain) : replaceCount(labels.rollDice, diceCount)}
					</button>
				</footer>
			</section>
		</div>,
		document.body,
	);
}
