const usernamePattern = /^[A-Za-z0-9._]{0,23}[A-Za-z0-9_]$/;

export function publicationUrl(value: unknown, username: unknown): string | null {
    if (
        typeof value !== 'string' ||
        typeof username !== 'string' ||
        !usernamePattern.test(username)
    )
        return null;
    const canonical =
        /^https:\/\/www\.tiktok\.com\/@([A-Za-z0-9._]{0,23}[A-Za-z0-9_])\/video\/([1-9][0-9]{5,24})$/.exec(
            value,
        );
    if (canonical && canonical[1].toLowerCase() === username.toLowerCase()) return value;
    const short =
        /^https:\/\/(?:(?:vm|vt)\.tiktok\.com\/|(?:www\.|m\.)?tiktok\.com\/t\/)[A-Za-z0-9_-]{4,64}\/?$/;
    return short.test(value) ? value : null;
}
