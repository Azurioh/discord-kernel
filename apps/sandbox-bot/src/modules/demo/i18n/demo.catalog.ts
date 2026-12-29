import type { KeyedCatalog, MessageKey } from "@azurioh/discord-kernel/i18n/catalog";
import {
	DEMO_MESSAGES,
	DEMO_SETTINGS_MESSAGES,
	VIEW_DEMO_MESSAGES,
} from "@/modules/demo/i18n/demo.messages";

/** The demo module's wording in English and French, keyed by its `*_MESSAGES` constants. */
export const DEMO_CATALOG: KeyedCatalog<
	| MessageKey<typeof DEMO_MESSAGES>
	| MessageKey<typeof DEMO_SETTINGS_MESSAGES>
	| MessageKey<typeof VIEW_DEMO_MESSAGES>
> = {
	[DEMO_MESSAGES.moduleName]: { en: "Settings demo", fr: "Démo des paramètres" },
	[DEMO_MESSAGES.configDescription]: {
		en: "Read and change the demo settings",
		fr: "Lire et modifier les paramètres de la démo",
	},
	[DEMO_MESSAGES.editDescription]: {
		en: "Open the settings screen",
		fr: "Ouvrir l'écran des paramètres",
	},
	[DEMO_MESSAGES.editIntro]: {
		en: "Pick a setting to change it. This screen is generated from the module's declaration.",
		fr: "Choisissez un paramètre pour le modifier. Cet écran est généré à partir de la déclaration du module.",
	},
	[DEMO_MESSAGES.showDescription]: {
		en: "Show every demo setting",
		fr: "Afficher tous les paramètres de la démo",
	},
	[DEMO_MESSAGES.setDescription]: {
		en: "Change one demo setting",
		fr: "Modifier un paramètre de la démo",
	},
	[DEMO_MESSAGES.setKeyDescription]: {
		en: "The setting to change",
		fr: "Le paramètre à modifier",
	},
	[DEMO_MESSAGES.setValueDescription]: {
		en: "The new value: JSON, or plain text",
		fr: "La nouvelle valeur : du JSON, ou du texte brut",
	},
	[DEMO_MESSAGES.resetDescription]: {
		en: "Put one demo setting, or all of them, back to the default",
		fr: "Remettre un paramètre de la démo, ou tous, à la valeur par défaut",
	},
	[DEMO_MESSAGES.resetKeyDescription]: {
		en: "The setting to reset, or all",
		fr: "Le paramètre à réinitialiser, ou tous",
	},
	[DEMO_MESSAGES.hiddenFields]: {
		en: "{count} more settings not shown.",
		fr: "{count} autres paramètres non affichés.",
	},
	[DEMO_MESSAGES.notSet]: { en: "*not set*", fr: "*non défini*" },
	[DEMO_MESSAGES.secretSet]: { en: "set (hidden)", fr: "défini (masqué)" },
	[DEMO_MESSAGES.secretNotSet]: { en: "not set", fr: "non défini" },
	[DEMO_MESSAGES.on]: { en: "on", fr: "activé" },
	[DEMO_MESSAGES.off]: { en: "off", fr: "désactivé" },
	[DEMO_MESSAGES.saved]: {
		en: "**{field}** saved (revision {revision}).",
		fr: "**{field}** enregistré (révision {revision}).",
	},
	[DEMO_MESSAGES.rejected]: {
		en: "Nothing was saved:\n{issues}",
		fr: "Rien n'a été enregistré :\n{issues}",
	},
	[DEMO_MESSAGES.resetOne]: {
		en: "**{field}** is back to its default.",
		fr: "**{field}** est revenu à sa valeur par défaut.",
	},
	[DEMO_MESSAGES.resetAll]: {
		en: "Every demo setting is back to its default.",
		fr: "Tous les paramètres de la démo sont revenus à leur valeur par défaut.",
	},
	[DEMO_MESSAGES.allFields]: { en: "All settings", fr: "Tous les paramètres" },
	[DEMO_MESSAGES.demoLogDescription]: {
		en: "Post a test message in the demo log channel",
		fr: "Publier un message de test dans le salon de journalisation de la démo",
	},
	[DEMO_MESSAGES.demoLogPost]: {
		en: "Test message from {member}: the demo log channel works.",
		fr: "Message de test de {member} : le salon de journalisation de la démo fonctionne.",
	},
	[DEMO_MESSAGES.demoLogPosted]: {
		en: "Posted a test message in {channel}.",
		fr: "Un message de test a été publié dans {channel}.",
	},
	[DEMO_MESSAGES.demoLogUnavailable]: {
		en: "The log channel cannot receive messages from the bot. Check its permissions there.",
		fr: "Le salon de journalisation ne peut pas recevoir de message du bot. Vérifiez ses permissions dans ce salon.",
	},

	[VIEW_DEMO_MESSAGES.description]: {
		en: "Try Components V2 in a message or paginator",
		fr: "Essayer les composants V2 dans un message ou sur plusieurs pages",
	},
	[VIEW_DEMO_MESSAGES.messageDescription]: {
		en: "Show a Components V2 message with an attached file",
		fr: "Afficher un message avec des composants V2 et un fichier joint",
	},
	[VIEW_DEMO_MESSAGES.ephemeralDescription]: {
		en: "Show the message only to you",
		fr: "Afficher le message uniquement pour vous",
	},
	[VIEW_DEMO_MESSAGES.messageHeading]: {
		en: "## Components V2 demo",
		fr: "## Démo des composants V2",
	},
	[VIEW_DEMO_MESSAGES.buttonSection]: {
		en: "Press the button to get a private confirmation.",
		fr: "Appuyez sur le bouton pour recevoir une confirmation privée.",
	},
	[VIEW_DEMO_MESSAGES.buttonLabel]: { en: "Test the button", fr: "Tester le bouton" },
	[VIEW_DEMO_MESSAGES.buttonReply]: {
		en: "The demo button works.",
		fr: "Le bouton de la démo fonctionne.",
	},
	[VIEW_DEMO_MESSAGES.thumbnailSection]: {
		en: "A section can display a thumbnail beside its text.",
		fr: "Une section peut afficher une miniature à côté du texte.",
	},
	[VIEW_DEMO_MESSAGES.thumbnailDescription]: {
		en: "Discord's default avatar on a blurple background",
		fr: "Avatar Discord par défaut sur fond bleu-violet",
	},
	[VIEW_DEMO_MESSAGES.firstGalleryDescription]: {
		en: "Discord's default avatar on a grey background",
		fr: "Avatar Discord par défaut sur fond gris",
	},
	[VIEW_DEMO_MESSAGES.secondGalleryDescription]: {
		en: "Discord's default avatar on a green background",
		fr: "Avatar Discord par défaut sur fond vert",
	},
	[VIEW_DEMO_MESSAGES.fileContents]: {
		en: "This file was generated by /view-demo message.",
		fr: "Ce fichier a été généré par /view-demo message.",
	},
	[VIEW_DEMO_MESSAGES.pagesDescription]: {
		en: "Browse three pages of items in a Components V2 message",
		fr: "Parcourir trois pages d’éléments dans un message avec des composants V2",
	},
	[VIEW_DEMO_MESSAGES.pagesHeading]: { en: "## V2 pagination", fr: "## Pagination V2" },
	[VIEW_DEMO_MESSAGES.pageItem]: { en: "Item {item}", fr: "Élément {item}" },

	[DEMO_SETTINGS_MESSAGES.title]: { en: "Demo", fr: "Démo" },
	[DEMO_SETTINGS_MESSAGES.description]: {
		en: "Settings of the sandbox demo module.",
		fr: "Paramètres du module de démonstration.",
	},
	[DEMO_SETTINGS_MESSAGES.logChannel]: { en: "Log channel", fr: "Salon de journalisation" },
	[DEMO_SETTINGS_MESSAGES.logChannelDescription]: {
		en: "A text or announcement channel.",
		fr: "Un salon textuel ou d'annonces.",
	},
	[DEMO_SETTINGS_MESSAGES.staffRole]: { en: "Staff role", fr: "Rôle du staff" },
	[DEMO_SETTINGS_MESSAGES.accent]: { en: "Accent colour", fr: "Couleur d'accent" },
	[DEMO_SETTINGS_MESSAGES.cooldown]: { en: "Cooldown (seconds)", fr: "Délai (secondes)" },
	[DEMO_SETTINGS_MESSAGES.mode]: { en: "Mode", fr: "Mode" },
	[DEMO_SETTINGS_MESSAGES.modeRelaxed]: { en: "Relaxed", fr: "Souple" },
	[DEMO_SETTINGS_MESSAGES.modeStrict]: { en: "Strict", fr: "Strict" },
	[DEMO_SETTINGS_MESSAGES.warnLimit]: { en: "Warning limit", fr: "Limite d'avertissements" },
	[DEMO_SETTINGS_MESSAGES.features]: { en: "Features", fr: "Fonctionnalités" },
	[DEMO_SETTINGS_MESSAGES.featuresWelcome]: {
		en: "Welcome message",
		fr: "Message de bienvenue",
	},
	[DEMO_SETTINGS_MESSAGES.featuresLogs]: { en: "Logs", fr: "Journaux" },
	[DEMO_SETTINGS_MESSAGES.apiKey]: { en: "API key", fr: "Clé d'API" },
	[DEMO_SETTINGS_MESSAGES.pingRoles]: { en: "Roles to ping", fr: "Rôles à mentionner" },
	[DEMO_SETTINGS_MESSAGES.timezone]: { en: "Time zone", fr: "Fuseau horaire" },
	[DEMO_SETTINGS_MESSAGES.timezoneDescription]: {
		en: "One of the offered time zones.",
		fr: "L'un des fuseaux horaires proposés.",
	},
	[DEMO_SETTINGS_MESSAGES.welcomeChannelName]: {
		en: "Welcome channel name",
		fr: "Nom du salon d'accueil",
	},
	[DEMO_SETTINGS_MESSAGES.welcomeChannelNameDescription]: {
		en: "A suggested name, or any other.",
		fr: "Un nom proposé, ou tout autre nom.",
	},
};
