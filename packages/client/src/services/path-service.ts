export interface PathService {
  app: string;
  appDatabase: string;
  avatars: string;
  temp: string;
  tempFile: (name: string) => string;
  avatar: (avatarId: string) => string;
  /**
   * Root directory of a single workspace's local data.
   *
   * Local data is isolated per account AND per workspace so that switching
   * between workspaces (for example from a notification) can never expose
   * another workspace's cached pages or search index.
   */
  workspace: (accountId: string, workspaceId: string) => string;
  /**
   * SQLite cache (and offline search index) of a single workspace.
   */
  workspaceDatabase: (accountId: string, workspaceId: string) => string;
  /**
   * Dedicated directory holding a workspace's search index artifacts.
   */
  workspaceSearchIndex: (accountId: string, workspaceId: string) => string;
  workspaceFiles: (accountId: string, workspaceId: string) => string;
  workspaceFile: (
    accountId: string,
    workspaceId: string,
    fileId: string,
    extension: string
  ) => string;
  dirname: (path: string) => string;
  filename: (path: string) => string;
  extension: (path: string) => string;
  assets: string;
  fonts: string;
  emojisDatabase: string;
  iconsDatabase: string;
  font: (name: string) => string;
}
