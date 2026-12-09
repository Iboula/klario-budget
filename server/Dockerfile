FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY BudgetServer.csproj .
RUN dotnet restore
COPY . .
RUN dotnet publish -c Release -o /out --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:8.0
WORKDIR /app
COPY --from=build /out .
RUN mkdir -p /data && chown app:app /data
USER app
ENV Urls=http://0.0.0.0:8080 \
    App__DataDir=/data
EXPOSE 8080
ENTRYPOINT ["dotnet", "BudgetServer.dll"]
