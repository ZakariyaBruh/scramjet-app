import referral from "../../catalog/referral.json";

// The Instagram follow discount: follow the shop, get a one-time code. Whop's promo codes hold the state, as
// the referral program does. It runs on trust: Instagram gives a website no way to check who follows.
export const FOLLOW_PERCENT = referral.follow_percent;
export const INSTAGRAM_HANDLE = "the.moonday.shop";
export const INSTAGRAM_URL = `https://www.instagram.com/${INSTAGRAM_HANDLE}/`;
export const followCodeFor = (key: string) => `FOLLOW-${key}`;
