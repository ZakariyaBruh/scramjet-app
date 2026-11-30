import { createServerFn } from "@tanstack/react-start";

// The country a pair of coordinates is in, for "Use my location". The browser sends the position; the server
// rounds it to about 10 km, asks a free reverse-geocoding service for the country code, and keeps nothing.
export const countryAt = createServerFn({ method: "POST" })
	.validator((input: { lat: number; lon: number }) => input)
	.handler(async ({ data }): Promise<string | null> => {
		const lat = Number(data?.lat);
		const lon = Number(data?.lon);
		if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
		try {
			const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat.toFixed(1)}&longitude=${lon.toFixed(1)}&localityLanguage=en`;
			const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
			if (!res.ok) return null;
			const body = (await res.json()) as { countryCode?: string };
			return typeof body.countryCode === "string" && /^[A-Za-z]{2}$/.test(body.countryCode) ? body.countryCode.toUpperCase() : null;
		} catch {
			return null;
		}
	});
