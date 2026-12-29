// Shared order, rarity and vector artwork for both languages.
export const catalog = {
	objects: [
		{
			id: "tenacity",
			rarity: null,
			outline: "M32 5 53 13v16q0 18-21 30Q11 47 11 29V13Z",
			detail: "M21 31l7 7 15-16",
		},
		{
			id: "tooFar",
			rarity: null,
			outline: "M7 49h11V37h12V25h12V13h14M7 57h49",
			detail: "M9 25 26 8M12 8h14v14",
		},
		{
			id: "chalet",
			rarity: null,
			outline: "M5 36 32 9l27 27M13 29v25h38V29M40 17v-6h8v14M26 54V37h12v17",
			detail: "M19 22l8 2 5-5 6 5 7-2M9 54h46",
		},
		{
			id: "chezParee",
			rarity: null,
			outline: "M29 55 9 35C-2 20 17 6 29 21c3-4 7-6 11-6M54 26q3 5-3 12L29 55",
			detail: "M49 4q1 10 10 11-9 1-10 11-1-10-10-11 9-1 10-11ZM29 28v15m-7.5-7.5h15",
		},
	],
	reactions: [
		{
			id: "toppe",
			effect: "heal",
			rarity: 1,
			outline: "M8 40 48 27l4 12-40 13zM17 37l4 12M29 25C15 17 40 14 28 5M39 21c-6-5 5-7 0-11",
			detail: "M4 37l4-1 6 18M49 30l7-2m-5 9 7-2",
		},
		{
			id: "biere",
			effect: "gain",
			rarity: 1,
			outline: "M11 23v29q0 4 4 4h25q4 0 4-4V23M44 26h7q6 0 6 6v7q0 6-6 6h-7M8 20a6 6 0 0 1 5-9q3-8 12-4 8-6 14 2 10-2 9 9-1 6-9 4H14q-5 0-6-2Z",
			detail: "M20 31v16m8-16v16m8-16v16",
		},
		{
			id: "choix",
			effect: "choice",
			rarity: 1,
			outline: "M32 56V40q0-13-19-17m0 0 2 11m-2-11 11-1M32 40q0-13 19-17m0 0-2 11m2-11-11-1",
			detail: "M5 9h14M47 10h14M54 3v14",
		},
		{
			id: "cigar",
			effect: "cigar",
			rarity: 2,
			outline: "M7 34q0-6 5-6h40q5 0 5 6v4q0 6-5 6H12q-5 0-5-6ZM13 28v16M37 28v16M45 28v16",
			detail: "M11 22c-11-8 7-8 0-17m10 16c-8-6 6-7 0-12M41 33v6",
		},
		{
			id: "stun",
			effect: "stun",
			rarity: 2,
			outline: "M20 28C-3 31 3 42 32 42s35-11 12-14M13 14l-6 6m0-6 6 6m40-6 6 6m-6 0 6-6",
			detail: "M36 4 20 31h11l-3 23 17-29H33Z",
		},
		{
			id: "tunnel",
			effect: "tunnel",
			rarity: 2,
			outline: "M5 53V32a27 27 0 0 1 54 0v21H49V32a17 17 0 0 0-34 0v21ZM32 5v10M13 13l7 7m31-7-7 7",
			detail: "M21 57l7-23m15 23-7-23M32 52v4m0-16v4",
		},
		{
			id: "bat",
			effect: "duoHeal",
			rarity: 2,
			outline: "M10 49 23 36Q27 28 32 22L46 8q4-4 9 1t1 9L42 32q-6 5-14 9L15 54M8 47l9 9-4 4-9-9ZM20 39l5 5",
			detail: "M9 20h14M16 13v14M41 48h14M48 41v14",
		},
		{
			id: "pisse",
			effect: "duoStun",
			rarity: 3,
			outline: "M18 37C1 38 1 49 17 50c6 9 26 8 29 1 18 1 15-12 1-13M20 43q11 6 24 0",
			detail: "M32 5C29 14 21 21 21 27a11 11 0 0 0 22 0c0-6-8-13-11-22ZM27 27q0 5 5 5",
		},
		{
			id: "mush",
			effect: "steal",
			rarity: 4,
			outline: "M9 35C0 35 8 7 32 7s32 28 23 28ZM25 35c0 10-11 22 7 22s7-12 7-22",
			detail: "M16 29a5 5 0 1 0 0-10m32 10a5 5 0 1 1 0-10M32 15a5 5 0 1 1-.1 0Z",
		},
		{
			id: "autisme",
			effect: "reactivate",
			rarity: 5,
			outline: "M21 10a25 25 0 1 0 22 0M32 4v24",
			detail: "M14 37h9l5-8 7 16 5-8h10",
		},
		{
			id: "metamorphose",
			effect: "transform",
			rarity: 5,
			outline: "M29 32C24 20 4 5 5 21q1 11 13 15C2 45 17 63 30 41M35 32C40 20 60 5 59 21q-1 11-13 15c16 9 1 27-12 5",
			detail: "M32 22v23m0-23-5-9m5 9 5-9M29 36l-12-9m18 9 12-9M9 4v8M5 8h8m38 2h8m-4-4v8",
		},
	],
} as const;

export type CatalogId = (typeof catalog)[keyof typeof catalog][number]["id"];
