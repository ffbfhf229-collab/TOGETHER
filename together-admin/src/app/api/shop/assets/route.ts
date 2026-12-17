import { ownerRoute, readBinary } from "@/server/http";
import { uploadAsset, uploadQuery } from "@/server/services/shop";

/** Artwork upload: the image is the raw request body (not JSON), at most 12 MB. */
export const POST = ownerRoute({ query: uploadQuery, limit: 20 }, async ({ req, query, adminId, ip }) => uploadAsset(await readBinary(req, 12 * 1024 * 1024), query.kind, { adminId, ip }));
