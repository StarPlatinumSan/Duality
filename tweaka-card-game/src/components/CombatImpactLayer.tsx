import { createPortal } from "react-dom";
import "./CombatImpactLayer.css";

export type CombatImpact = {
	id: number;
	x: number;
	y: number;
	value: number;
	kind: "damage" | "burn" | "poison" | "slash" | "heal" | "miss" | "immune" | "tweak";
	label?: string;
};

export default function CombatImpactLayer({ impacts }: { impacts: CombatImpact[] }) {
	return createPortal(
		<div className="combat-impact-layer" aria-live="polite" aria-atomic="false">
			{impacts.map((impact) => (
				<div className={`combat-impact is-${impact.kind}`} style={{ left: impact.x, top: impact.y }} key={impact.id}>
					<strong>{impact.kind === "tweak" ? `+${impact.value}` : impact.value}</strong>
					{impact.label && <span>{impact.label}</span>}
				</div>
			))}
		</div>,
		document.body,
	);
}
