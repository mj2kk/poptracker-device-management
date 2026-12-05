export type SharedProps = {
    auth: {
        user: { id: number; name: string; username: string } | null;
    };
    urls: { login: string; logout: string; dashboard: string };
    [key: string]: unknown;
};
