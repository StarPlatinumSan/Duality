import { useId, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import "./RangeChoiceDialog.css";

type RangeChoiceDialogProps = {
	title: string;
	description: string | ((value: number) => string);
	valueLabel: string;
	unit: string;
	confirmLabel: string;
	cancelLabel: string;
	min: number;
	max: number;
	initialValue?: number;
	onConfirm: (value: number) => void;
	onCancel: () => void;
};

export default function RangeChoiceDialog({ title, description, valueLabel, unit, confirmLabel, cancelLabel, min, max, initialValue = min, onConfirm, onCancel }: RangeChoiceDialogProps) {
	const titleId = useId();
	const descriptionId = useId();
	const [value, setValue] = useState(() => Math.min(max, Math.max(min, initialValue)));
	const progress = max === min ? 100 : ((value - min) / (max - min)) * 100;

	return createPortal(
		<div
			className="range-choice-backdrop"
			role="presentation"
			onPointerDown={(event) => {
				if (event.target === event.currentTarget) onCancel();
			}}
		>
			<section onKeyDown={(event) => { if (event.key === "Escape") onCancel(); }} className="range-choice-panel" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}>
				<header>
					<span>{valueLabel}</span>
					<h2 id={titleId}>{title}</h2>
				</header>
				<p id={descriptionId}>{typeof description === "function" ? description(value) : description}</p>
				<div className="range-choice-value" aria-live="polite">
					<strong>{value}</strong>
					<span>{unit}</span>
				</div>
				<label className="range-choice-slider">
					<span className="sr-only">{valueLabel}</span>
					<input
						type="range"
						min={min}
						max={max}
						value={value}
						style={{ "--range-progress": `${progress}%` } as CSSProperties}
						onChange={(event) => setValue(Number(event.target.value))}
					/>
					<span className="range-choice-limits">
						<b>{min}</b>
						<b>{max}</b>
					</span>
				</label>
				<footer>
					<button type="button" onClick={onCancel}>{cancelLabel}</button>
					<button className="confirm" type="button" autoFocus onClick={() => onConfirm(value)}>{confirmLabel}</button>
				</footer>
			</section>
		</div>,
		document.body,
	);
}
