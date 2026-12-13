"""Resolve city, country and continent searches using the airport directory."""
import re
import unicodedata

COUNTRY_ALIASES = {
    "uk": "United Kingdom", "gb": "United Kingdom", "great britain": "United Kingdom",
    "usa": "United States", "us": "United States", "united states of america": "United States",
    "uae": "United Arab Emirates",
}
AIRPORT_CODE = re.compile(r"[A-Z]{3}$")
CONTINENT_COUNTRIES = {
    "Europe": (
        "Albania|Andorra|Austria|Belarus|Belgium|Bosnia and Herzegovina|Bulgaria|Croatia|Czechia|Czech Republic|"
        "Denmark|Estonia|Faroe Islands|Finland|France|Germany|Gibraltar|Greece|Guernsey|Hungary|Iceland|Ireland|"
        "Isle of Man|Italy|Jersey|Kosovo|Latvia|Liechtenstein|Lithuania|Luxembourg|Malta|Moldova|Monaco|"
        "Montenegro|Netherlands|North Macedonia|Norway|Poland|Portugal|Romania|Russia|Russian Federation|"
        "San Marino|Serbia|Slovakia|Slovenia|Spain|Sweden|Switzerland|Ukraine|United Kingdom|Vatican City"
    ),
    "Asia": (
        "Afghanistan|Armenia|Azerbaijan|Bahrain|Bangladesh|Bhutan|Brunei|Cambodia|China|Cyprus|Georgia|"
        "Hong Kong|India|Indonesia|Iran|Iraq|Israel|Japan|Jordan|Kazakhstan|Kuwait|Kyrgyzstan|Laos|"
        "Lebanon|Macao|Macau|Malaysia|Maldives|Mongolia|Myanmar|Nepal|North Korea|Oman|Pakistan|Palestine|"
        "Philippines|Qatar|Saudi Arabia|Singapore|South Korea|Sri Lanka|Syria|Taiwan|Tajikistan|Thailand|"
        "Timor-Leste|Türkiye|Turkey|Turkmenistan|United Arab Emirates|Uzbekistan|Vietnam|Viet Nam|Yemen"
    ),
    "Africa": (
        "Algeria|Angola|Benin|Botswana|Burkina Faso|Burundi|Cabo Verde|Cape Verde|Cameroon|Central African Republic|"
        "Chad|Comoros|Congo|Democratic Republic of the Congo|Djibouti|Egypt|Equatorial Guinea|Eritrea|Eswatini|"
        "Ethiopia|Gabon|Gambia|Ghana|Guinea|Guinea-Bissau|Côte d’Ivoire|Ivory Coast|Kenya|Lesotho|Liberia|Libya|"
        "Madagascar|Malawi|Mali|Mauritania|Mauritius|Mayotte|Morocco|Mozambique|Namibia|Niger|Nigeria|Réunion|"
        "Rwanda|São Tomé and Príncipe|Senegal|Seychelles|Sierra Leone|Somalia|South Africa|South Sudan|Sudan|"
        "Tanzania|Togo|Tunisia|Uganda|Western Sahara|Zambia|Zimbabwe"
    ),
    "North America": (
        "Anguilla|Antigua and Barbuda|Aruba|Bahamas|Barbados|Belize|Bermuda|British Virgin Islands|Canada|"
        "Cayman Islands|Costa Rica|Cuba|Curaçao|Dominica|Dominican Republic|El Salvador|Greenland|Grenada|"
        "Guadeloupe|Guatemala|Haiti|Honduras|Jamaica|Martinique|Mexico|Montserrat|Nicaragua|Panama|Puerto Rico|"
        "Saint Kitts and Nevis|Saint Lucia|Saint Martin|Saint Vincent and the Grenadines|Sint Maarten|"
        "Trinidad and Tobago|Turks and Caicos Islands|United States|United States Virgin Islands"
    ),
    "South America": (
        "Argentina|Bolivia|Brazil|Chile|Colombia|Ecuador|Falkland Islands|French Guiana|Guyana|Paraguay|"
        "Peru|Suriname|Uruguay|Venezuela"
    ),
    "Oceania": (
        "American Samoa|Australia|Cook Islands|Fiji|French Polynesia|Guam|Kiribati|Marshall Islands|Micronesia|"
        "Nauru|New Caledonia|New Zealand|Niue|Norfolk Island|Northern Mariana Islands|Palau|Papua New Guinea|"
        "Samoa|Solomon Islands|Tonga|Tuvalu|Vanuatu|Wallis and Futuna"
    ),
}


def normalise(name):
    return "".join(char for char in unicodedata.normalize("NFD", name)
                   if not unicodedata.combining(char)).strip().lower()


COUNTRY_CONTINENTS = {
    normalise(country): continent
    for continent, names in CONTINENT_COUNTRIES.items()
    for country in names.split("|")
}
CONTINENTS = {normalise(name): name for name in CONTINENT_COUNTRIES}


def resolve_location(query, places, strict=False, route_counts=None):
    """Return provider city codes and the corresponding physical airport codes."""
    code = query.strip().upper()
    if AIRPORT_CODE.fullmatch(code) and (strict or normalise(query) not in COUNTRY_ALIASES):
        if strict:
            return [code], [code]
        for metro, place in places.items():
            aliases = [a for a in place.get("search", []) if AIRPORT_CODE.fullmatch(a)]
            if code == metro or code in aliases:
                return [code], list(dict.fromkeys([*([code] if code in aliases else []), *aliases] or [code]))
        if code in places or not any(normalise(p.get("name", "")) == normalise(query) for p in places.values()):
            return [code], [code]
    if strict:
        raise ValueError("Exact airport searches require three-letter airport codes")
    name = normalise(query)
    country = normalise(COUNTRY_ALIASES.get(name, name))
    continent = CONTINENTS.get(name)
    targets = [code for code, place in places.items()
               if normalise(place.get("country", "")) == country
               or (continent and COUNTRY_CONTINENTS.get(normalise(place.get("country", ""))) == continent)]
    if targets and route_counts:
        targets.sort(key=lambda code: (-route_counts.get(code, 0), code))
    if not targets:
        targets = [code for code, place in places.items()
                   if name in [normalise(place.get("name", "")), *map(normalise, place.get("search", []))]]
    airports = list(dict.fromkeys(airport for code in targets
                    for airport in ([a for a in places[code].get("search", []) if AIRPORT_CODE.fullmatch(a)] or [code])))
    return targets, airports
