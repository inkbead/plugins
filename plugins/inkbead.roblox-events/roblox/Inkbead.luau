-- Send no user names and no user IDs, and nothing else about a single player.
--
-- ServerScriptService/Inkbead (ModuleScript). From a server script:
--   local Inkbead = require(game.ServerScriptService.Inkbead)
--   game.Players.PlayerAdded:Connect(function() Inkbead.track("join") end)
--   Inkbead.track("purchase", { robux = 99, item = "Gold sword" })  -- where a purchase is granted
--
-- Needs Experience Settings > Security > Allow HTTP Requests, and a secret named inkbead_webhook that holds the ink_wh_
-- part of the webhook's address. The game never sees the secret itself.
local HttpService = game:GetService("HttpService")

local URL = "https://in.inkbead.app/h"
local FLUSH_EVERY = 30 -- seconds; the webhook takes 60 requests a minute from all servers together
local MAX_BATCH = 40

local authorization = HttpService:GetSecret("inkbead_webhook"):AddPrefix("Bearer ")
local queue = {}

local Inkbead = {}

function Inkbead.flush()
	if #queue == 0 then
		return
	end
	local batch = queue
	queue = {}
	local sent, response = pcall(function()
		return HttpService:RequestAsync({
			Url = URL,
			Method = "POST",
			Headers = { ["Content-Type"] = "application/json", Authorization = authorization },
			Body = HttpService:JSONEncode({ job = game.JobId, events = batch }),
		})
	end)
	-- A batch that fails is dropped: gameplay never waits for this.
	if not sent then
		warn("Inkbead:", response)
	elseif not response.Success then
		warn("Inkbead: HTTP", response.StatusCode)
	end
end

function Inkbead.track(kind: string, data: { [string]: any }?)
	table.insert(queue, { kind = kind, data = data, at = os.time() })
	if #queue >= MAX_BATCH then
		task.spawn(Inkbead.flush)
	end
end

task.spawn(function()
	while task.wait(FLUSH_EVERY) do
		Inkbead.flush()
	end
end)
game:BindToClose(Inkbead.flush)

return Inkbead
