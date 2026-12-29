"use server";

import { redirect } from "next/navigation";
import { createNectAction } from "nectic/actions";

export const greet = createNectAction().handle(({ outcome }) => outcome.success("hello from action").ok());
export const go = createNectAction().handle(() => redirect("/"));
