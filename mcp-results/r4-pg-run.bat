@echo off
node "C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-pg-probe.js" >> "C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-pg-node.txt" 2>&1
echo exit=%ERRORLEVEL% >> "C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-pg-node.txt"
