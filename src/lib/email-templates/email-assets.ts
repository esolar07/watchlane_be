import { config } from "../../config/env";

const ABSOLUTE_URL_PATTERN = /^https?:\/\//i;

function resolveEmailAssetUrl(fileOrUrl: string): string {
  if (ABSOLUTE_URL_PATTERN.test(fileOrUrl)) return fileOrUrl;
  return `${config.email.assetsBaseUrl.replace(/\/+$/, "")}/${fileOrUrl.replace(/^\/+/, "")}`;
}

export function lightLogoUrl(): string {
  return resolveEmailAssetUrl(config.email.lightLogo);
}

export function darkLogoUrl(): string {
  return resolveEmailAssetUrl(config.email.darkLogo);
}
