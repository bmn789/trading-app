import type { MiddlewareHandler } from "astro";

// process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

export const onRequest:MiddlewareHandler = async (context, next) => {

    const METHOD = context.request.method
    if(METHOD === "HEAD" || METHOD === "OPTIONS"){
        return new Response(null, { status: 200 });
    }
    const url = context.url.searchParams.entries()
    
    return next();
};