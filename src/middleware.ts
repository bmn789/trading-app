import type { MiddlewareHandler } from "astro";
import { getDb } from "./lib/server/db";

// process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

export const onRequest:MiddlewareHandler = async (context, next) => {

    const METHOD = context.request.method
    if(METHOD === "HEAD" || METHOD === "OPTIONS"){
        return new Response(null, { status: 200 });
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