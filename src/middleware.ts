import type { MiddlewareHandler } from "astro";
import { getDb } from "./lib/server/db";
import { getSecret } from "astro:env/server";

// process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

const SITE = getSecret('SITE');

export const onRequest: MiddlewareHandler = async (context, next) => {

    const METHOD = context.request.method
    if (METHOD === "HEAD" || METHOD === "OPTIONS") {
        return new Response(null, { status: 200 });
    }


    if (SITE === "account" && context.url.pathname !== "/account_creation") {
        return context.rewrite(new URL("/account_creation", context.url));
    }

    // Ensure MongoDB is connected for every /api request (getDb caches the connection, so this is cheap after the first call)
    if (context.url.pathname.startsWith("/api/")) {
        try {
            await getDb();
        } catch (e) {
            console.error("MongoDB connection failed:", e);
            return new Response(JSON.stringify({ error: "Database unavailable" }), {
                status: 503,
                headers: { "Content-Type": "application/json" },
            });
        }
    }

    return next();
};