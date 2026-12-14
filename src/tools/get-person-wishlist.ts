import { z } from 'zod';
import { ApiHttpError, NO_ACCOUNT_CODE } from '../client/a2me-api-client.js';
import { requireAuth } from '../auth/auth-context.js';
import { A2MeApiClient } from '../client/a2me-api-client.js';
import { config } from '../config.js';
import { resolvePersonInput } from './resolve-person.js';

export const getPersonWishlistSchema = z.object({
  personName: z.string().min(1),
});

export async function getPersonWishlist(input: z.infer<typeof getPersonWishlistSchema>) {
  const auth = requireAuth();
  const client = new A2MeApiClient(config.a2meApiUrl, config.a2meAuthToken);
  try {

  const resolved = await resolvePersonInput(client, auth.userId, input.personName);
  if (!resolved.ok) {
    return {
      content: [{ type: 'text' as const, text: JSON.stringify({ error: resolved.message }) }],
    };
  }

  // The ownership guard uses the real signed-in id from GET /me (requireAuth() can hold a placeholder
  // id), so your own list never carries claim state even if the api mislabels the view.
  const me = await client.getMe();
  const wishlists = await client.getPersonWishlists(resolved.personId, me.id);
  if (wishlists.length === 0 || wishlists.every((w) => w.items.length === 0)) {
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({
            message: `${resolved.displayName}'s wishlist is empty or not shared with you.`,
          }),
        },
      ],
    };
  }

  const structuredContent = {
    personName: resolved.displayName,
    wishlists,
  };

  return {
    structuredContent,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(structuredContent, null, 2),
      },
    ],
  };
  } catch (err) {
    if (err instanceof ApiHttpError && err.status === 403 && err.code !== NO_ACCOUNT_CODE) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              error:
                'The server declined access to this data (permission denied) — this is an access problem, not empty data. If this connection is new, the A2Me API may not have rolled out access for this tool yet.',
            }),
          },
        ],
      };
    }
    throw err;
  }
}


export const getPersonWishlistToolDefinition = {
  name: 'get_person_wishlist',
  description:
    "A family member's wishlist — for gift ideas and birthday/holiday planning. Items include notes, links, and price estimates when the person shared them. mostWanted: true marks items the person flagged \"Most wanted\" (lead with those). priceEstimate is free text as entered; the API has no currency field, so a bare number has no known currency.",
  inputSchema: {
    type: 'object' as const,
    properties: {
      personName: {
        type: 'string',
        description: 'Family member name or relationship (fuzzy)',
      },
    },
    required: ['personName'],
  },
};
