import { env } from "cloudflare:workers";
import {
	ApplicationCommandOptionType,
	ApplicationCommandType,
	ComponentType,
	MessageFlags,
	type RESTPatchAPIWebhookWithTokenMessageJSONBody,
	type RESTPostAPIApplicationCommandsJSONBody,
} from "discord-api-types/v10";
import Command from "../Command";
import { fetchCache } from "../util/fetchCache";
import { rest } from "../util/globals";
import { findJSONObjectAround } from "../util/stringParsing";

type TextSettings = {
	x: number;
	y: number;
	w: number;
	h: number;
	rotation?: number | null;
	font?: string;
	font_color?: string;
	outline_color?: string;
	outline_width?: number;
	force_caps?: boolean;
	text_align?: string;
	vertical_align?: string;
	font_max_size?: number;
};
type ResolvedText = { width: number; height: number; text: string };
type MemeSettings = {
	id: number;
	uid: number;
	name: string;
	w: number;
	h: number;
	file_type: string;
	url_name: string;
	altNames: string;
	safe_for_work: string;
	default_settings: string;
	has_transparency: 0 | 1;
	private: 0 | 1;
};

enum SearchScore {
	NoMatch,
	PartialAltMatch,
	PartialNameMatch,
	PartialAltMatchStart,
	PartialNameMatchStart,
	FullAltMatch,
	FullURLMatch,
	FullNameMatch,
	FullIDMatch,
}

export class Meme extends Command {
	private static readonly FONTS = ["arial", "impact", "comic sans ms"];
	static override chatInputData = {
		name: "meme",
		description: "Crea un meme a partire da un'immagine",
		type: ApplicationCommandType.ChatInput,
		options: [
			{
				name: "template",
				description: "Il template da usare",
				type: ApplicationCommandOptionType.String,
				required: true,
				autocomplete: true,
			},
			{
				name: "text1",
				description: "Il primo testo da inserire",
				type: ApplicationCommandOptionType.String,
			},
			{
				name: "text2",
				description: "Il secondo testo da inserire",
				type: ApplicationCommandOptionType.String,
			},
			{
				name: "text3",
				description: "Il terzo testo da inserire",
				type: ApplicationCommandOptionType.String,
			},
			{
				name: "text4",
				description: "Il quarto testo da inserire",
				type: ApplicationCommandOptionType.String,
			},
			{
				name: "text5",
				description: "Il quinto testo da inserire",
				type: ApplicationCommandOptionType.String,
			},
		],
	} as const satisfies RESTPostAPIApplicationCommandsJSONBody;

	private static loadMemes = async () => {
		const res = await fetchCache(
			"https://imgflip.com/memegenerator",
			{},
			86400,
		);
		if (!res.ok)
			return console.error(
				"Failed to retrieve meme generator response:",
				res.status,
				res.statusText,
			);
		const html = await res.text();
		const match = html.match(/\bmemes\s*=\s*[{[]/);

		if (!match?.index)
			return console.error("Failed to find memes object inside response");
		return Object.values(
			findJSONObjectAround<MemeSettings[] | Record<number, MemeSettings>>(
				html,
				match.index + match[0].length - 1,
				0,
			),
		);
	};

	private static getSettings = async (url: URL) => {
		if (url.origin !== "https://imgflip.com") return;
		const match = url.pathname.match(/\/s\/meme\/([^./]+)\.([^/]+)$/);

		if (!match) return;
		const [, name, ext] = match;
		const memes = await this.loadMemes();
		const meme = memes?.find((m) => m.url_name === name && m.file_type === ext);
		const settings = JSON.parse(
			meme?.default_settings || "[]",
		) as TextSettings[];
		return { meme, settings };
	};

	static override async chatInput(
		{ reply, defer }: ChatInputReplies,
		{
			options: { template, text1, text2, text3, text4, text5 },
			fullRoute,
			request: { url: baseURL },
		}: ChatInputArgs<typeof Meme.chatInputData>,
	) {
		if (
			URL.canParse(template) &&
			new URL(template).origin !== "https://i.imgflip.com"
		)
			return reply({
				content: "Devi specificare il nome file del template su imgflip!",
				flags: MessageFlags.Ephemeral,
			});
		if (!template.includes(".")) template += ".jpg";
		template = template.replace(/\s/g, "-");
		const url = new URL(template, "https://imgflip.com/s/meme/");

		if (!text1)
			return reply({
				flags: MessageFlags.IsComponentsV2,
				components: [
					{
						type: ComponentType.MediaGallery,
						items: [{ media: { url: url.href } }],
					},
				],
			});
		const [img, { meme = { w: 0, h: 0 }, settings } = {}] = await Promise.all([
			fetch(url),
			this.getSettings(url).catch(console.error),
		]);
		if (!img.ok || !img.body)
			return reply({
				content: "Impossibile caricare l'immagine di template!",
				flags: MessageFlags.Ephemeral,
			});
		defer();
		const [body1, body2] = img.body.tee();
		const transformer = env.IMAGES.input(body1);
		if (!meme.w) {
			const info = await env.IMAGES.info(body2);

			if ("width" in info) {
				meme.w = info.width;
				meme.h = info.height;
			}
		}
		await Promise.all([
			this.applyText(
				transformer,
				text1,
				baseURL,
				settings?.[0] ?? {
					w: meme.w * 0.98,
					h: meme.h / 4,
					font: "impact",
					font_color: "#ffffff",
					force_caps: true,
					outline_color: "#000000",
					text_align: "center",
					font_max_size: Math.round(meme.w / 10),
					vertical_align: "top",
					x: meme.w * 0.01,
					y: meme.h / 24,
				},
			),
			text2 &&
				this.applyText(
					transformer,
					text2,
					baseURL,
					settings?.[1] ?? {
						w: meme.w * 0.98,
						h: meme.h / 4,
						font: "impact",
						font_color: "#ffffff",
						force_caps: true,
						outline_color: "#000000",
						text_align: "center",
						font_max_size: Math.round(meme.w / 10),
						vertical_align: "bottom",
						x: meme.w * 0.01,
						y: (meme.h * 17) / 24,
					},
				),
			text3 &&
				this.applyText(
					transformer,
					text3,
					baseURL,
					settings?.[2] ?? {
						w: meme.w * 0.98,
						h: meme.h / 4,
						font: "impact",
						font_color: "#ffffff",
						force_caps: true,
						outline_color: "#000000",
						text_align: "center",
						font_max_size: Math.round(meme.w / 10),
						vertical_align: "middle",
						x: meme.w * 0.01,
						y: (meme.h * 3) / 8,
					},
				),
			text4 &&
				(!settings || settings[3]) &&
				this.applyText(transformer, text4, baseURL, settings?.[3]),
			text5 &&
				(!settings || settings[4]) &&
				this.applyText(transformer, text5, baseURL, settings?.[4]),
		]);
		const result = await transformer.output({ format: "image/png" });
		return rest.patch(fullRoute, {
			body: {
				attachments: [{ id: 0, filename: "meme.png" }],
			} satisfies RESTPatchAPIWebhookWithTokenMessageJSONBody,
			files: [
				{
					data: await result.response().bytes(),
					name: "meme.png",
					contentType: "image/png",
				},
			],
		});
	}

	static override async autocomplete(
		{ autocomplete }: AutoCompleteReplies,
		{ options: { template } }: AutoCompleteArgs<(typeof Meme)["chatInputData"]>,
	) {
		const memes = await this.loadMemes();

		if (!memes) return autocomplete();
		template = template.toLowerCase();
		return autocomplete({
			choices: memes
				.map<[SearchScore, MemeSettings]>((meme) => {
					if (!template) return [SearchScore.PartialNameMatchStart, meme];
					if (template === String(meme.id))
						return [SearchScore.FullIDMatch, meme];
					const name = meme.name.toLowerCase();
					if (template === name) return [SearchScore.FullNameMatch, meme];
					if (template === meme.url_name.toLowerCase())
						return [SearchScore.FullURLMatch, meme];
					const alts = meme.altNames
						.split(/\s*,\s*/g)
						.map((v) => v.toLowerCase());
					if (alts.includes(template)) return [SearchScore.FullAltMatch, meme];
					if (name.startsWith(template))
						return [SearchScore.PartialNameMatchStart, meme];
					if (alts.some((a) => a.startsWith(template)))
						return [SearchScore.PartialAltMatchStart, meme];
					if (name.includes(template))
						return [SearchScore.PartialNameMatch, meme];
					if (alts.some((a) => a.includes(template)))
						return [SearchScore.PartialAltMatch, meme];
					return [SearchScore.NoMatch, meme];
				})
				.filter(([s]) => s)
				.sort(([a], [b]) => b - a)
				.slice(0, 25)
				.map(([, m]) => ({
					name: m.name,
					value: `${m.url_name}.${m.file_type}`,
				})),
		});
	}

	private static applyText = async (
		transformer: ImageTransformer,
		text: string,
		baseURL: string | URL,
		settings: TextSettings = { h: Infinity, w: Infinity, x: 80, y: 80 },
	) => {
		text = text.trim();
		if (!text) return;
		const maxSize = settings.font_max_size ?? 100;
		let maxWidth = 0,
			size = maxSize;
		const words = await Promise.all(
			text.split(/\s+/g).map(async (t): Promise<ResolvedText> => {
				const info = (await env.IMAGES.info(
					(
						await this.createText(t, settings, baseURL, size).output({
							format: "image/png",
						})
					).image(),
				)) as Extract<ImageInfoResponse, { fileSize: number }>;

				if (info.width > maxWidth) maxWidth = info.width;
				return { text: t, height: info.height, width: info.width };
			}),
		);
		let lines: ResolvedText[] = this.computeLines(words, size, settings.w),
			lineHeight = this.computeLineHeight(size),
			textHeight = lineHeight * lines.length;

		if (maxWidth > settings.w)
			({ size, lines, lineHeight, textHeight } = this.computeSize(
				Math.floor(size * (settings.w / maxWidth)),
				size,
				words,
				settings,
			));
		while (textHeight > settings.h)
			({ size, lines, lineHeight, textHeight } = this.computeSize(
				size - 1,
				size,
				words,
				settings,
			));
		let top = settings.y ?? 40;
		if (settings.vertical_align === "middle")
			top += (settings.h - textHeight) / 2;
		else if (settings.vertical_align === "bottom")
			top += settings.h - textHeight;
		for (const line of lines) {
			const margin = (lineHeight - line.height) / 2;
			top += margin;
			let left = settings.x ?? 40;

			if (settings.text_align === "center")
				left += (settings.w - line.width) / 2;
			transformer.draw(this.createText(line.text, settings, baseURL, size), {
				top,
				left,
			});
			top += line.height + margin;
		}
	};

	private static createText = (
		text: string,
		settings: TextSettings,
		baseURL: string | URL,
		size = settings.font_max_size,
	) => {
		const transformer = env.IMAGES.text(
			settings?.force_caps ? text.toUpperCase() : text,
			{
				font: {
					url: new URL(
						`/fonts/${settings.font && this.FONTS.includes(settings.font) ? settings.font : "arial"}.ttf`,
						baseURL,
					).href,
				},
				color: settings.font_color ?? "#000000",
				size: size ?? 50,
			},
		);
		const rotate =
			settings.rotation ? Math.round(settings.rotation / 90) * 90 : 0;

		if (rotate > 0 && rotate < 360)
			transformer.transform({ rotate: rotate as 90 | 180 | 270 });
		return transformer;
	};

	private static computeLines = (
		words: ResolvedText[],
		size: number,
		width: number,
	) =>
		words.reduce<ResolvedText[]>(
			(lines, word) => {
				const line = lines.at(-1)!;
				const lineWidth = line.width + size * 0.25 + word.width;

				if (lineWidth > width && line.width > 0) lines.push({ ...word });
				else {
					if (line.text) line.text += " ";
					line.text += word.text;
					line.width = lineWidth;
					if (word.height > line.height) line.height = word.height;
				}
				return lines;
			},
			[{ height: 0, text: "", width: -size * 0.25 }],
		);

	private static computeSize = (
		newSize: number,
		oldSize: number,
		words: ResolvedText[],
		settings: TextSettings,
	) => {
		const ratio = newSize / oldSize;
		for (const word of words) {
			word.width *= ratio;
			word.height *= ratio;
		}
		const lines = this.computeLines(words, newSize, settings.w);
		const lineHeight = this.computeLineHeight(newSize);

		return {
			size: newSize,
			lines,
			lineHeight,
			textHeight: lineHeight * lines.length,
		};
	};

	private static computeLineHeight = (size: number) =>
		size *
		(size <= 8 ? 1
		: size <= 18 ? 2 - 8 / size
		: size <= 20 ? 1.4
		: size <= 24 ? 4 / 3
		: size <= 30 ? 1.2
		: size <= 36 ? 10 / 9
		: 1);
}
