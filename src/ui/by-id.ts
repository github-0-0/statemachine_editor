// An element of idx.html. Those are always there, so nobody has to check for null.
export const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
