import { query } from "../config/database.js";
import { createR2Scanner } from "./r2-import.js";

// Concurrent manual imports share one in-flight listing per backend.
export const scanner = createR2Scanner(query);
