import 'dotenv/config';
import {loadServerConfig} from '../server/config/env.ts';
import {
  DISCORD_MODERATION_SLASH_COMMANDS,
  DISCORD_SLASH_COMMANDS,
  registerDiscordModerationCommands,
  registerDiscordSlashCommands,
} from '../server/services/discordBot.ts';

async function main() {
  const args = process.argv.slice(2);
  const scope: 'guild' | 'global' | undefined = args.includes('--global')
    ? 'global'
    : args.includes('--guild')
      ? 'guild'
      : undefined;
  const includeModeration = args.includes('--include-moderation');

  const config = loadServerConfig();
  if (includeModeration) {
    const all = [...DISCORD_SLASH_COMMANDS, ...DISCORD_MODERATION_SLASH_COMMANDS];
    console.info(
      `Registering ${all.length} Maple Discord slash commands (${all.map((c) => `/${c.name}`).join(', ')})...`,
    );
    const result = await registerDiscordModerationCommands(config, {
      scope,
      includeCoreCommands: true,
    });
    console.info(
      `Registered ${result.commandsCount} ${result.scope} commands successfully at ${result.endpoint}: ${result.commandNames.map((n) => `/${n}`).join(', ')}`,
    );
    return;
  }

  console.info(
    `Registering ${DISCORD_SLASH_COMMANDS.length} Maple Discord slash commands (${DISCORD_SLASH_COMMANDS.map((c) => `/${c.name}`).join(', ')})...`,
  );

  const result = await registerDiscordSlashCommands(config, {scope});
  console.info(
    `Registered ${result.commandsCount} ${result.scope} commands successfully at ${result.endpoint}: ${result.commandNames.map((n) => `/${n}`).join(', ')}`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
