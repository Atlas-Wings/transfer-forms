interface ImportMetaEnv {
	readonly PUBLIC_BACKOFFICE_API_URL?: string;
	readonly PUBLIC_BRAND_ID?: string;
	readonly PUBLIC_GOOGLE_MAPS_KEY?: string;
	readonly PUBLIC_WHATSAPP_NUMBER?: string;
	readonly PUBLIC_USE_MOCK?: string;
}
interface ImportMeta {
	readonly env: ImportMetaEnv;
}
