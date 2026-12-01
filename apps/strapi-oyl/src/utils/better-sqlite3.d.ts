/**
 * better-sqlite3 ships no types (and @types/better-sqlite3 isn't a dependency). oyl-data.ts types the
 * handle itself (its `Db` interface); this only gives the constructor a shape, so a strict program
 * that imports oyl-data.ts (camis-php-oyl's parity test) compiles. Referenced from oyl-data.ts.
 */
declare module 'better-sqlite3' {
  const Database: new (path: string, options?: { readonly?: boolean; fileMustExist?: boolean }) => unknown
  export default Database
}
