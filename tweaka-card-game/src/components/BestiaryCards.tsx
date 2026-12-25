import { catalog } from "../data/catalog";
import type { GameContent } from "../data/content";

type Props = {
	section: keyof typeof catalog;
	bestiary: GameContent["bestiary"];
};

export default function BestiaryCards({ section, bestiary }: Props) {
	return (
		<div className="catalog-grid">
			{catalog[section].map(({ id, rarity, outline, detail }) => {
				const card = bestiary.cards[id];
				return (
					<article className="catalog-card" key={id}>
						<header>
							<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
								<path d={outline} />
								<path d={detail} />
							</svg>
							<div>
								<h3>{card.name}</h3>
								<span data-rarity={rarity}>
									{rarity ? `${bestiary.rarities[rarity - 1]} · ${rarity}/5` : card.badge}
								</span>
							</div>
						</header>
						<p>{card.description}</p>
					</article>
				);
			})}
		</div>
	);
}
