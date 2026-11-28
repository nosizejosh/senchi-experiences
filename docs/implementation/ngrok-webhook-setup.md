# Ngrok Webhook Setup for Payment Testing

## Overview

This guide explains how to set up ngrok for testing payment webhooks during development. Ngrok provides a stable, reliable tunnel for webhook testing.

## Why Ngrok?

- **Stable Connection**: More reliable than localtunnel
- **Free Tier**: 360 requests/minute (sufficient for webhook testing)
- **Easy Setup**: Simple configuration
- **Web Inspector**: Built-in dashboard at `http://localhost:4040`

## Setup Instructions

### 1. Install Ngrok

```bash
# Windows (via winget)
winget install ngrok.ngrok

# macOS (via Homebrew)
brew install ngrok

# Or download from https://ngrok.com/download
```

### 2. Create Free Account & Get Auth Token

1. Sign up at: https://dashboard.ngrok.com/signup
2. Get your authtoken: https://dashboard.ngrok.com/get-started/your-authtoken
3. Configure ngrok:

```bash
ngrok config add-authtoken YOUR_AUTH_TOKEN
```

### 3. Configure Nuxt for Ngrok Host

Add to `nuxt.config.ts`:

```typescript
export default defineNuxtConfig({
  // ... other config
  vite: {
    server: {
      allowedHosts: ['.ngrok-free.dev', '.loca.lt', 'localhost']
    }
  }
})
```

### 4. Start Ngrok

```bash
ngrok http 3000
```

This will display a URL like: `https://abc123.ngrok-free.dev`

### 5. Get Tunnel URL

You can also get the URL programmatically:

```bash
curl -s http://127.0.0.1:4040/api/tunnels | jq -r '.tunnels[0].public_url'
```

## Polar Webhook Configuration

### Critical: Webhook URL Path

The Better Auth Polar plugin registers the webhook endpoint at:

```
/api/auth/polar/webhooks
```

**Note the plural "webhooks"** - this is important!

### Configure in Polar Dashboard

1. Go to Polar Dashboard → Settings → Webhooks
2. Add new webhook:
   - **URL**: `https://YOUR-NGROK-URL.ngrok-free.dev/api/auth/polar/webhooks`
   - **Events**: Select all customer and subscription events
   - **Secret**: Copy the generated secret to your `.env`

### Environment Variables

```bash
# .env
NUXT_POLAR_WEBHOOK_SECRET=polar_whs_your_webhook_secret_here
```

## How Polar Webhooks Work

### Two-Step Customer Creation

When a user signs up, Polar creates the customer in two steps:

1. **`customer.created`** - Fires immediately with `external_id: null`
2. **`customer.updated`** or **`customer.state_changed`** - Fires shortly after with `external_id` set to the user's ID

The `polar_customer_id` is only linked to the user when a webhook with `external_id` is received.

### Webhook Flow

```
User Signup
    ↓
Better Auth creates user in database
    ↓
Polar plugin creates customer in Polar (with user ID as external_id)
    ↓
Polar sends customer.created webhook (external_id may be null initially)
    ↓
Polar sends customer.updated/state_changed webhook (external_id populated)
    ↓
Webhook handler updates user.polar_customer_id in database
```

## Testing the Integration

### 1. Start Services

**Terminal 1: Start Ngrok**
```bash
ngrok http 3000
```

**Terminal 2: Start Dev Server**
```bash
npm run dev
```

### 2. Update Polar Webhook URL

Copy the ngrok URL and update in Polar dashboard:
```
https://YOUR-NGROK-URL.ngrok-free.dev/api/auth/polar/webhooks
```

### 3. Create Test User

1. Go to `http://localhost:3000/signup`
2. Create a new account
3. Check server logs for webhook activity
4. Verify `polar_customer_id` in database

### 4. Verify in Database

```sql
SELECT id, name, email, polar_customer_id FROM "user" ORDER BY created_at DESC LIMIT 1;
```

## Troubleshooting

### Webhook Returns 404

- **Check URL path**: Must be `/api/auth/polar/webhooks` (plural)
- **Verify ngrok is running**: Check `http://localhost:4040`
- **Check allowedHosts**: Ensure `.ngrok-free.dev` is in `nuxt.config.ts`

### Webhook Returns 500

- **Check server logs**: Look for error messages
- **Verify webhook secret**: Must match Polar dashboard
- **Check JSON parsing**: Ensure payload is valid

### polar_customer_id Not Set

- **Check for customer.updated webhook**: The `external_id` is set in a follow-up webhook
- **Retry failed webhooks**: In Polar dashboard, retry any failed deliveries
- **Check server logs**: Look for "Linked Polar customer" message

### Rate Limit (ERR_NGROK_734)

- **Wait 1 minute**: Free tier limit resets quickly
- **Don't browse app through ngrok**: Only use for webhooks
- **Access app at localhost:3000**: For normal development

### Tunnel Unavailable

- **Restart ngrok**: Stop and start again
- **Check internet connection**: Ngrok requires internet
- **Update webhook URL**: Ngrok URL changes each restart (free tier)

## Best Practices

1. **Use localhost for development**: Only use ngrok URL for webhooks
2. **Keep ngrok running**: Don't restart unnecessarily (URL changes)
3. **Monitor webhook logs**: Check Polar dashboard for delivery status
4. **Test with fresh users**: Avoid confusion with existing test data
5. **Check server logs**: Look for "Polar webhook received" messages

## Production Deployment

For production:
- Use your actual domain for webhook URLs
- Set up proper SSL certificates
- Configure webhook security with proper secrets
- Monitor webhook delivery and implement retry logic

## Related Documentation

- [Polar Better Auth Plugin](https://docs.polar.sh/integrate/better-auth)
- [Better Auth Polar Documentation](https://www.better-auth.com/docs/plugins/polar)
- [Ngrok Documentation](https://ngrok.com/docs)
